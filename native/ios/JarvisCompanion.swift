import SwiftUI
import Foundation
import LocalAuthentication
import Security
import AVFoundation
import UIKit
import UserNotifications

struct DeviceRequest: Codable, Identifiable {
    let id: String
    let kind: String
    let payload: String
}

struct ChatTurn: Decodable, Identifiable {
    let request_id: String
    let question: String
    let answer: String?
    var id: String { request_id }
}
struct PersonalChat: Decodable, Identifiable {
    let id: String
    let title: String
    let scope: String
    let turns: [ChatTurn]?
}

struct Reply: Decodable {
    let credential: String?
    let requests: [DeviceRequest]?
    let request: DeviceRequest?
    let chatEnabled: Bool?
    let briefEnabled: Bool?
    let pushAvailable: Bool?
    let pushRegistered: Bool?
    let summary: String?
    let conversations: [PersonalChat]?
    let conversation: PersonalChat?
}

enum CompanionError: Error { case invalidOrigin, invalidResponse, rejected(Int), vaultUnavailable }

struct SavedPairing: Codable {
    let origin: String
    let credential: String
}

/// Local-only storage. Keys are invalidated by biometric enrollment changes and cannot migrate to another device.
enum PairingVault {
    private static var identity: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "studio.trinity.jarvis.companion.pairing",
         kSecAttrAccount as String: "trusted-device"]
    }
    static func exists() -> Bool {
        var query = identity
        query[kSecReturnAttributes as String] = true
        query[kSecUseAuthenticationUI as String] = kSecUseAuthenticationUIFail
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        return status == errSecSuccess || status == errSecInteractionNotAllowed || status == errSecAuthFailed
    }
    static func biometricContext() async throws -> LAContext {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error),
              try await context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics,
                                               localizedReason: "Unlock your trusted JARVIS device") else {
            throw CompanionError.vaultUnavailable
        }
        return context
    }
    static func store(_ pairing: SavedPairing, using context: LAContext) throws {
        guard let access = SecAccessControlCreateWithFlags(nil,
            kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, nil) else {
            throw CompanionError.vaultUnavailable
        }
        var query = identity
        query[kSecAttrAccessControl as String] = access
        query[kSecAttrSynchronizable as String] = false
        query[kSecValueData as String] = try JSONEncoder().encode(pairing)
        query[kSecUseAuthenticationContext as String] = context
        guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess else {
            throw CompanionError.vaultUnavailable
        }
    }
    static func load(using context: LAContext) throws -> SavedPairing {
        var query = identity
        query[kSecReturnData as String] = true
        query[kSecUseAuthenticationContext as String] = context
        var value: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &value) == errSecSuccess,
              let data = value as? Data, data.count <= 4096 else {
            throw CompanionError.vaultUnavailable
        }
        return try JSONDecoder().decode(SavedPairing.self, from: data)
    }
    @discardableResult static func forget() -> Bool {
        let status = SecItemDelete(identity as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}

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
        config.timeoutIntervalForRequest = operation == "chat/send" ? 90 : 15
        config.timeoutIntervalForResource = operation == "chat/send" ? 100 : 20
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
            guard data.count < (operation.hasPrefix("chat/") ? 1048576 : 65536) else { throw CompanionError.invalidResponse }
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
    @Published var nativeChatConsent = false
    @Published var nativeBriefConsent = false
    @Published var draft = ""
    @Published private(set) var chatEnabled = false
    @Published private(set) var briefEnabled = false
    @Published private(set) var pushAvailable = false
    @Published private(set) var pushRegistered = false
    @Published private(set) var chats: [PersonalChat] = []
    @Published private(set) var current: PersonalChat?
    @Published private(set) var conversationId: String?
    @Published private(set) var briefing = ""
    @Published private(set) var saved = PairingVault.exists()
    private var generation = 0
    private let speaker = AVSpeechSynthesizer()
    private var origin: URL?
    private var credential: String?

    func pair() async {
        guard !busy, !connected, !saved else { return }
        let started = generation
        busy = true
        defer { busy = false }
        do {
            let base = try CompanionAPI.https(server, originOnly: true)
            let token = code.trimmingCharacters(in: .whitespacesAndNewlines)
            code = ""
            guard !token.isEmpty, token.count <= 180 else { throw CompanionError.invalidResponse }
            let reply = try await CompanionAPI.call(base, "pair", [
                "credential": token, "platform": "ios-native", "consent": true,
                "nativeChatConsent": nativeChatConsent, "nativeBriefConsent": nativeBriefConsent
            ])
            guard started == generation else { return }
            guard let next = reply.credential, !next.isEmpty, next.count <= 180 else {
                throw CompanionError.invalidResponse
            }
            origin = base
            credential = next
            connected = true
            applyGrants(reply)
            nativeChatConsent = false; nativeBriefConsent = false
            status = "Paired. Credentials remain in memory only."
        } catch { if started == generation { status = "Pairing failed. Verify the HTTPS origin and code." } }
    }

    private func clear() {
        generation += 1
        credential = nil
        origin = nil
        connected = false
        code = ""
        requests = []
        accepted = nil
        chatEnabled = false; briefEnabled = false
        pushAvailable = false; pushRegistered = false
        clearChat(); briefing = ""
    }

    private func clearChat() {
        speaker.stopSpeaking(at: .immediate)
        chats = []; current = nil; conversationId = nil; draft = ""
    }
    private func applyGrants(_ reply: Reply) {
        chatEnabled = reply.chatEnabled == true; briefEnabled = reply.briefEnabled == true
        pushAvailable = reply.pushAvailable == true; pushRegistered = reply.pushRegistered == true
        if !chatEnabled { clearChat() }
        if !briefEnabled { briefing = "" }
    }

    private func failure(_ error: Error) {
        requests = []
        accepted = nil
        chatEnabled = false; briefEnabled = false; clearChat(); briefing = ""
        if let problem = error as? CompanionError, case .rejected(let http) = problem,
           http == 401 || http == 403 {
            _ = PairingVault.forget(); saved = PairingVault.exists(); clear()
        }
        status = "Request unavailable. Verify pairing, server and permissions."
    }

    func background() {
        if saved { clear(); status = "Trusted device locked." }
        else {
            generation += 1; code = ""; requests = []; accepted = nil
            chatEnabled = false; briefEnabled = false; clearChat(); briefing = ""
        }
    }

    func trust() async {
        guard !busy, !saved, let origin, let credential else { return }
        busy = true
        let started = generation
        defer { busy = false }
        do {
            let context = try await PairingVault.biometricContext()
            defer { context.invalidate() }
            guard started == generation else { return }
            try PairingVault.store(SavedPairing(origin: origin.absoluteString, credential: credential), using: context)
            saved = true
            clear()
            status = "Trusted device locked. Unlock with biometrics."
        } catch {
            saved = PairingVault.exists()
            status = "Pairing not saved. Strong biometrics and a device passcode are required."
        }
    }

    func unlock() async {
        guard !busy, saved, !connected else { return }
        busy = true
        let started = generation
        defer { busy = false }
        do {
            let context = try await PairingVault.biometricContext()
            defer { context.invalidate() }
            guard started == generation else { return }
            let pairing = try PairingVault.load(using: context)
            let base = try CompanionAPI.https(pairing.origin, originOnly: true)
            guard !pairing.credential.isEmpty, pairing.credential.count <= 180 else {
                throw CompanionError.invalidResponse
            }
            let reply = try await CompanionAPI.call(base, "poll", ["credential": pairing.credential])
            guard started == generation, reply.requests != nil else { return }
            origin = base; credential = pairing.credential; connected = true
            applyGrants(reply)
            status = "Trusted pairing verified. Check requests."
        } catch {
            guard started == generation else { return }
            if let problem = error as? CompanionError, case .rejected(let http) = problem,
               http == 401 || http == 403 {
                _ = PairingVault.forget(); saved = PairingVault.exists()
            }
            clear()
            status = "Unlock or server verification failed. Retry or forget local trust."
        }
    }

    func lock() {
        guard saved else { return }
        clear()
        status = "Trusted device locked."
    }

    func forget() {
        guard !busy else { return }
        clear()
        let removed = PairingVault.forget()
        saved = PairingVault.exists()
        status = removed ? "Local trust removed. Revoke remotely if needed." : "Local trust could not be removed."
    }

    func poll() async {
        guard !busy, let origin, let credential else { return }
        busy = true
        let started = generation
        defer { busy = false }
        do {
            let reply = try await CompanionAPI.call(origin, "poll", ["credential": credential])
            guard started == generation else { return }
            guard let items = reply.requests else { throw CompanionError.invalidResponse }
            applyGrants(reply)
            requests = Array(items.prefix(10)).filter {
                UUID(uuidString: $0.id) != nil && $0.payload.count <= 2000 &&
                ["note", "link"].contains($0.kind)
            }
            status = requests.isEmpty ? "No pending requests" : "Review requests below"
        } catch { if started == generation { failure(error) } }
    }

    func registerPush(_ token: String) async {
        guard !busy, pushAvailable, let origin, let credential else {
            status = "Notification registration unavailable. Check requests and retry."
            return
        }
        busy = true
        let started = generation
        defer { busy = false }
        do {
            _ = try await CompanionAPI.call(origin, "push/register",
                ["credential": credential, "token": token, "consent": true])
            guard started == generation else { return }
            pushRegistered = true
            status = "Private request notifications enabled."
        } catch { if started == generation { failure(error) } }
    }
    func unregisterPush() async {
        guard !busy, let origin, let credential else { return }
        busy = true
        let started = generation
        defer { busy = false }
        do {
            _ = try await CompanionAPI.call(origin, "push/unregister", ["credential": credential])
            guard started == generation else { return }
            pushRegistered = false
            UIApplication.shared.unregisterForRemoteNotifications()
            status = "Private request notifications disabled."
        } catch { if started == generation { failure(error) } }
    }

    func loadBrief() async {
        guard !busy, briefEnabled, let origin, let credential else { return }
        busy = true; briefing = ""
        let started = generation
        defer { busy = false }
        do {
            let reply = try await CompanionAPI.call(origin, "brief", ["credential": credential])
            guard started == generation else { return }
            guard let summary = reply.summary, summary.count <= 16000 else { throw CompanionError.invalidResponse }
            briefing = summary
        } catch {
            if started == generation { failure(error) }
        }
    }

    func speak(_ answer: String) {
        guard chatEnabled, connected, !answer.isEmpty, answer.utf16.count <= 12000 else { return }
        speaker.stopSpeaking(at: .immediate)
        speaker.speak(AVSpeechUtterance(string: answer))
    }
    func stopSpeaking() { speaker.stopSpeaking(at: .immediate) }

    func newChat() {
        guard chatEnabled, !busy else { return }
        current = nil; conversationId = UUID().uuidString.lowercased(); draft = ""
    }

    private func chatCall(_ operation: String, fields: [String: Any]) async {
        guard !busy, chatEnabled, let origin, let credential else { return }
        busy = true
        let started = generation
        defer { busy = false }
        do {
            var body = fields; body["credential"] = credential
            let reply = try await CompanionAPI.call(origin, operation, body)
            guard started == generation else { return }
            if operation == "chat/list" {
                guard let items = reply.conversations else { throw CompanionError.invalidResponse }
                chats = Array(items.prefix(20)).filter { $0.scope == "personal" && UUID(uuidString: $0.id) != nil }
            } else {
                guard let chat = reply.conversation, chat.scope == "personal",
                      UUID(uuidString: chat.id) != nil, chat.id.lowercased() == conversationId?.lowercased()
                      else { throw CompanionError.invalidResponse }
                current = chat
                if operation == "chat/send" { draft = "" }
            }
            status = "Personal conversations synchronized."
        } catch {
            guard started == generation else { return }
            if let problem = error as? CompanionError, case .rejected(let http) = problem, http == 401 || http == 403 {
                failure(error)
            } else {
                status = "Chat unavailable. Refresh history before sending again."
            }
        }
    }
    func listChats() async { await chatCall("chat/list", fields: [:]) }
    func openChat(_ id: String) async {
        guard !busy, chatEnabled, UUID(uuidString: id) != nil else { return }
        conversationId = id; current = nil; draft = ""
        await chatCall("chat/detail", fields: ["conversationId": id])
    }
    func refreshChat() async {
        guard let id = conversationId else { return }
        await chatCall("chat/detail", fields: ["conversationId": id])
    }
    func sendChat() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let id = conversationId, !text.isEmpty, text.utf16.count <= 6000 else { return }
        await chatCall("chat/send", fields: ["conversationId": id,
            "requestId": UUID().uuidString.lowercased(), "prompt": text])
    }

    func decide(_ item: DeviceRequest, accept: Bool) async {
        guard !busy, let origin, let credential else { return }
        busy = true
        accepted = nil
        let started = generation
        defer { busy = false }
        do {
            let reply = try await CompanionAPI.call(origin, "decide", [
                "credential": credential, "id": item.id, "accept": accept
            ])
            guard started == generation else { return }
            requests.removeAll { $0.id == item.id }
            if accept {
                guard let reviewed = reply.request, reviewed.id == item.id,
                      reviewed.kind == item.kind, reviewed.payload == item.payload else {
                    throw CompanionError.invalidResponse
                }
                accepted = reviewed
                status = "Accepted locally. Choose whether to use the content."
            } else { status = "Declined" }
        } catch { if started == generation { failure(error) } }
    }

    func disconnect() async {
        guard !busy, let origin, let credential else { return }
        busy = true
        defer { _ = PairingVault.forget(); saved = PairingVault.exists(); clear(); busy = false }
        do {
            _ = try await CompanionAPI.call(origin, "disconnect", ["credential": credential])
            status = "Device credential revoked."
        } catch { status = "Disconnected locally. Revoke from your workspace if necessary." }
    }
}

private extension Notification.Name {
    static let jarvisPushToken = Notification.Name("studio.trinity.jarvis.push-token")
    static let jarvisPushFailed = Notification.Name("studio.trinity.jarvis.push-failed")
}

final class JarvisPushDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        NotificationCenter.default.post(name: .jarvisPushToken, object: token)
    }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .jarvisPushFailed, object: nil)
    }
}

struct CompanionView: View {
    @StateObject private var model = CompanionModel()
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var reviewing: DeviceRequest?
    @State private var pairing = false
    @State private var trusting = false
    @State private var forgetting = false
    @State private var sending = false
    @State private var enablingPush = false
    @State private var awaitingPush = false
    @State private var pushMessage = ""
    private let orange = Color(red: 1, green: 0.416, blue: 0)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("JARVIS").font(.system(size: 42, weight: .black)).foregroundStyle(orange)
                Text("Secure device companion").font(.title2.bold())
                Text("Pair with your own trusted HTTPS workspace. Every action requires local approval.")
                    .foregroundStyle(.secondary)
                if model.saved && !model.connected {
                    Button("Unlock trusted device") { Task { await model.unlock() } }.buttonStyle(.borderedProminent)
                    Button("Forget local trust", role: .destructive) { forgetting = true }
                } else if !model.connected {
                    TextField("https://your-workspace.example", text: $model.server)
                        .textContentType(.URL).keyboardType(.URL).textInputAutocapitalization(.never)
                        .autocorrectionDisabled().textFieldStyle(.roundedBorder)
                    SecureField("One-time pairing code", text: $model.code).textFieldStyle(.roundedBorder)
                    Toggle("Allow personal AI conversations (owner approval required)", isOn: $model.nativeChatConsent)
                    Toggle("Allow read-only personal briefing (owner approval required)", isOn: $model.nativeBriefConsent)
                    Button("Review and pair") { pairing = true }.buttonStyle(.borderedProminent)
                } else {
                    if model.saved { Button("Lock trusted device") { model.lock() }.buttonStyle(.bordered) }
                    else { Button("Trust this device with biometrics") { trusting = true }.buttonStyle(.bordered) }
                    Button("Check requests") { Task { await model.poll() } }.buttonStyle(.borderedProminent)
                    if model.pushAvailable {
                        Button("Enable or refresh private request notifications") { enablingPush = true }.buttonStyle(.bordered)
                    }
                    if model.pushRegistered {
                        Button("Disable private request notifications") { Task { await model.unregisterPush() } }.buttonStyle(.bordered)
                    }
                    if !pushMessage.isEmpty { Text(pushMessage).font(.footnote).foregroundStyle(.secondary) }
                    Button("Disconnect and revoke", role: .destructive) {
                        Task { await model.disconnect() }
                    }.buttonStyle(.bordered)
                }
                Text(model.status).font(.footnote).foregroundStyle(.secondary)
                if model.briefEnabled {
                    Text("Personal briefing").font(.title2.bold())
                    Button("Load personal briefing") { Task { await model.loadBrief() } }.buttonStyle(.bordered)
                    if !model.briefing.isEmpty { Text(model.briefing).textSelection(.enabled) }
                }
                if model.chatEnabled {
                    Text("Personal AI conversations").font(.title2.bold())
                    Button("Load recent conversations") { Task { await model.listChats() } }.buttonStyle(.bordered)
                    Button("New conversation") { model.newChat() }.buttonStyle(.bordered)
                    ForEach(model.chats) { chat in
                        Button(chat.title) { Task { await model.openChat(chat.id) } }.buttonStyle(.bordered)
                    }
                    if let chat = model.current {
                        ForEach(chat.turns ?? []) { turn in
                            Text(turn.question).fontWeight(.semibold).textSelection(.enabled)
                            if let answer = turn.answer {
                                Text(answer).textSelection(.enabled)
                                Button("Read answer aloud") { model.speak(answer) }.buttonStyle(.bordered)
                            }
                        }
                    }
                    if model.conversationId != nil {
                        Button("Stop speaking") { model.stopSpeaking() }.buttonStyle(.bordered)
                        Button("Refresh conversation") { Task { await model.refreshChat() } }.buttonStyle(.bordered)
                        TextField("Message JARVIS", text: $model.draft, axis: .vertical).textFieldStyle(.roundedBorder)
                        Text("You may use the iOS keyboard’s dictation if available.").font(.footnote).foregroundStyle(.secondary)
                        Button("Review and send") { sending = true }.buttonStyle(.borderedProminent)
                            .disabled(model.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.draft.utf16.count > 6000)
                    }
                }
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
        .alert("Trust this device?", isPresented: $trusting) {
            Button("Cancel", role: .cancel) {}
            Button("Confirm") { Task { await model.trust() } }
        } message: { Text("Save only the pairing credential in this device’s biometric-protected Keychain. JARVIS locks it in the background.") }
        .alert("Forget local trust?", isPresented: $forgetting) {
            Button("Cancel", role: .cancel) {}
            Button("Forget", role: .destructive) { model.forget() }
        } message: { Text("This removes the saved pairing here. Revoke it from your workspace if necessary.") }
        .alert("Send to your AI workspace?", isPresented: $sending) {
            Button("Cancel", role: .cancel) {}
            Button("Send") { Task { await model.sendChat() } }
        } message: { Text(model.draft + "\n\nThis may use your configured AI budget.") }
        .alert("Enable private notifications?", isPresented: $enablingPush) {
            Button("Cancel", role: .cancel) {}
            Button("Enable") {
                awaitingPush = true
                Task {
                    do {
                        let allowed = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
                        guard awaitingPush, allowed else {
                            awaitingPush = false; pushMessage = "Notification permission unavailable."; return
                        }
                        UIApplication.shared.registerForRemoteNotifications()
                        pushMessage = "Waiting for Apple device registration."
                    } catch { awaitingPush = false; pushMessage = "Notification permission unavailable." }
                }
            }
        } message: { Text("Apple will receive only a generic device-request alert. No private request text is included.") }
        .onReceive(NotificationCenter.default.publisher(for: .jarvisPushToken)) { event in
            guard awaitingPush, phase == .active, let token = event.object as? String else { return }
            awaitingPush = false; pushMessage = ""
            Task { await model.registerPush(token) }
        }
        .onReceive(NotificationCenter.default.publisher(for: .jarvisPushFailed)) { _ in
            if awaitingPush { awaitingPush = false; pushMessage = "Apple registration unavailable. Verify device signing and retry." }
        }
        .onChange(of: phase) { _, next in
            if next == .background { reviewing = nil; pairing = false; trusting = false; forgetting = false; sending = false; enablingPush = false; awaitingPush = false; pushMessage = ""; model.background() }
        }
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
    @UIApplicationDelegateAdaptor(JarvisPushDelegate.self) private var pushDelegate
    var body: some Scene { WindowGroup { CompanionView() } }
}
