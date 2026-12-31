import SwiftUI
import Foundation

struct DeviceRequest: Codable, Identifiable {
    let id: String
    let kind: String
    let payload: String
}

struct Reply: Decodable {
    let credential: String?
    let requests: [DeviceRequest]?
    let request: DeviceRequest?
}

enum CompanionError: Error { case invalidOrigin, invalidResponse, rejected(Int) }

final class RejectRedirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct CompanionAPI {
    static func https(_ raw: String, originOnly: Bool = false) throws -> URL {
        guard raw.count <= 2000,
              var parts = URLComponents(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)),
              parts.scheme?.lowercased() == "https",
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil else { throw CompanionError.invalidOrigin }
        if originOnly {
            guard (parts.path.isEmpty || parts.path == "/"), parts.query == nil,
                  parts.fragment == nil else { throw CompanionError.invalidOrigin }
            parts.path = ""
            parts.host = host.lowercased()
            parts.scheme = "https"
            if parts.port == 443 { parts.port = nil }
        }
        guard let url = parts.url else { throw CompanionError.invalidOrigin }
        return url
    }

    static func call(_ origin: URL, _ operation: String, _ fields: [String: Any]) async throws -> Reply {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 20
        let session = URLSession(configuration: config, delegate: RejectRedirects(), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        let endpoint = origin.appendingPathComponent("v1/companion/client/" + operation)
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(origin.absoluteString, forHTTPHeaderField: "Origin")
        request.httpBody = try JSONSerialization.data(withJSONObject: fields)
        let (stream, response) = try await session.bytes(for: request)
        guard let http = response as? HTTPURLResponse else { throw CompanionError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else { throw CompanionError.rejected(http.statusCode) }
        var data = Data()
        for try await byte in stream {
            guard data.count < 65536 else { throw CompanionError.invalidResponse }
            data.append(byte)
        }
        return try JSONDecoder().decode(Reply.self, from: data)
    }
}

@MainActor
final class CompanionModel: ObservableObject {
    @Published var server = ""
    @Published var code = ""
    @Published private(set) var connected = false
    @Published private(set) var busy = false
    @Published private(set) var status = "Not paired"
    @Published private(set) var requests: [DeviceRequest] = []
    @Published private(set) var accepted: DeviceRequest?
    private var origin: URL?
    private var credential: String?

    func pair() async {
        guard !busy, !connected else { return }
        busy = true
        defer { busy = false }
        do {
            let base = try CompanionAPI.https(server, originOnly: true)
            let token = code.trimmingCharacters(in: .whitespacesAndNewlines)
            code = ""
            guard !token.isEmpty, token.count <= 180 else { throw CompanionError.invalidResponse }
            let reply = try await CompanionAPI.call(base, "pair", [
                "credential": token, "platform": "ios-native", "consent": true
            ])
            guard let next = reply.credential, !next.isEmpty, next.count <= 180 else {
                throw CompanionError.invalidResponse
            }
            origin = base
            credential = next
            connected = true
            status = "Paired. Credentials remain in memory only."
        } catch { status = "Pairing failed. Verify the HTTPS origin and code." }
    }

    private func clear() {
        credential = nil
        origin = nil
        connected = false
        code = ""
        requests = []
        accepted = nil
    }

    private func failure(_ error: Error) {
        requests = []
        accepted = nil
        if let problem = error as? CompanionError, case .rejected(let http) = problem,
           http == 401 || http == 403 { clear() }
        status = "Request unavailable. Verify pairing, server and permissions."
    }

    func poll() async {
        guard !busy, let origin, let credential else { return }
        busy = true
        defer { busy = false }
        do {
            let reply = try await CompanionAPI.call(origin, "poll", ["credential": credential])
            guard let items = reply.requests else { throw CompanionError.invalidResponse }
            requests = Array(items.prefix(10)).filter {
                UUID(uuidString: $0.id) != nil && $0.payload.count <= 2000 &&
                ["note", "link"].contains($0.kind)
            }
            status = requests.isEmpty ? "No pending requests" : "Review requests below"
        } catch { failure(error) }
    }

    func decide(_ item: DeviceRequest, accept: Bool) async {
        guard !busy, let origin, let credential else { return }
        busy = true
        accepted = nil
        defer { busy = false }
        do {
            let reply = try await CompanionAPI.call(origin, "decide", [
                "credential": credential, "id": item.id, "accept": accept
            ])
            requests.removeAll { $0.id == item.id }
            if accept {
                guard let reviewed = reply.request, reviewed.id == item.id,
                      reviewed.kind == item.kind, reviewed.payload == item.payload else {
                    throw CompanionError.invalidResponse
                }
                accepted = reviewed
                status = "Accepted locally. Choose whether to use the content."
            } else { status = "Declined" }
        } catch { failure(error) }
    }

    func disconnect() async {
        guard !busy, let origin, let credential else { return }
        busy = true
        defer { clear(); busy = false }
        do {
            _ = try await CompanionAPI.call(origin, "disconnect", ["credential": credential])
            status = "Device credential revoked."
        } catch { status = "Disconnected locally. Revoke from your workspace if necessary." }
    }
}

struct CompanionView: View {
    @StateObject private var model = CompanionModel()
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var reviewing: DeviceRequest?
    @State private var pairing = false
    private let orange = Color(red: 1, green: 0.416, blue: 0)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("JARVIS").font(.system(size: 42, weight: .black)).foregroundStyle(orange)
                Text("Secure device companion").font(.title2.bold())
                Text("Pair with your own trusted HTTPS workspace. Every action requires local approval.")
                    .foregroundStyle(.secondary)
                if !model.connected {
                    TextField("https://your-workspace.example", text: $model.server)
                        .textContentType(.URL).keyboardType(.URL).textInputAutocapitalization(.never)
                        .autocorrectionDisabled().textFieldStyle(.roundedBorder)
                    SecureField("One-time pairing code", text: $model.code).textFieldStyle(.roundedBorder)
                    Button("Review and pair") { pairing = true }.buttonStyle(.borderedProminent)
                } else {
                    Button("Check requests") { Task { await model.poll() } }.buttonStyle(.borderedProminent)
                    Button("Disconnect and revoke", role: .destructive) {
                        Task { await model.disconnect() }
                    }.buttonStyle(.bordered)
                }
                Text(model.status).font(.footnote).foregroundStyle(.secondary)
                ForEach(model.requests) { item in
                    VStack(alignment: .leading, spacing: 10) {
                        Text(item.kind == "link" ? "HTTPS link" : "Note").font(.headline)
                        Text(item.payload).textSelection(.enabled)
                        HStack {
                            Button("Accept locally") { reviewing = item }.buttonStyle(.borderedProminent)
                            Button("Decline") { Task { await model.decide(item, accept: false) } }
                                .buttonStyle(.bordered)
                        }
                    }.padding().frame(maxWidth: .infinity, alignment: .leading)
                        .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 14))
                }
                if let item = model.accepted {
                    Text(item.payload).textSelection(.enabled)
                    if item.kind == "note" {
                        ShareLink(item: item.payload) { Label("Share reviewed note", systemImage: "square.and.arrow.up") }
                            .buttonStyle(.bordered)
                    } else if let url = try? CompanionAPI.https(item.payload) {
                        Button("Open reviewed HTTPS link") { openURL(url) }.buttonStyle(.bordered)
                    }
                }
            }.padding(24).disabled(model.busy)
        }
        .background(Color.black).preferredColorScheme(.dark).tint(orange)
        .overlay { if phase != .active { Color.black.ignoresSafeArea() } }
        .alert("Pair device?", isPresented: $pairing) {
            Button("Cancel", role: .cancel) {}
            Button("Confirm") { Task { await model.pair() } }
        } message: { Text("Allow note and link requests from your trusted workspace?") }
        .alert("Approve request?", isPresented: Binding(
            get: { reviewing != nil }, set: { if !$0 { reviewing = nil } }
        ), presenting: reviewing) { item in
            Button("Cancel", role: .cancel) {}
            Button("Confirm") { Task { await model.decide(item, accept: true) } }
        } message: { item in Text(item.payload) }
        .task(id: phase) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                await model.poll()
                do { try await Task.sleep(for: .seconds(15)) } catch { break }
            }
        }
    }
}

@main
struct JarvisCompanionApp: App {
    var body: some Scene { WindowGroup { CompanionView() } }
}
