import { lookup } from "node:dns/promises";
import { connect, createServer, isIP, type Socket } from "node:net";
import { isPrivateAddress } from "../../../src/domain/actions/network";

export interface EgressOptions {
  /** Tests substitute a resolver for local fixtures; production uses the defaults. */
  resolve?: (host: string) => Promise<string[]>;
  blocked?: (ip: string) => boolean;
  ports?: (port: number) => boolean;
  dial?: (address: string, port: number) => { host: string; port: number };
}

/**
 * A loopback forward proxy that every runtime must use. It resolves the name itself and
 * connects to the address it checked, so DNS rebinding cannot reach private networks.
 */
export async function createEgress(options: EgressOptions = {}) {
  const resolve =
    options.resolve ??
    (async (host: string) =>
      isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address));
  const blocked = options.blocked ?? isPrivateAddress;
  const ports = options.ports ?? ((port: number) => port === 80 || port === 443);
  const dial = options.dial ?? ((host: string, port: number) => ({ host, port }));
  const sockets = new Set<Socket>();
  const track = (s: Socket) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
    s.on("error", () => s.destroy());
  };

  async function open(host: string, port: number): Promise<Socket> {
    if (!ports(port)) throw new Error("port_refused");
    const addresses = await resolve(host);
    if (!addresses.length || addresses.some(blocked)) throw new Error("address_refused");
    return new Promise((done, fail) => {
      const upstream = connect(dial(addresses[0]!, port), () => done(upstream));
      track(upstream);
      upstream.once("error", fail);
      upstream.setTimeout(60_000, () => upstream.destroy());
    });
  }

  /**
   * Tells the client not to reuse the connection. Without this it may send its next request
   * down a socket whose far end is closing (or belongs to another host) and fail at random.
   */
  function pipeClosing(upstream: Socket, client: Socket) {
    let head = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf("\r\n\r\n");
      if (end < 0) {
        if (head.length > 65_536) client.destroy();
        return;
      }
      const lines = head.subarray(0, end).toString("latin1").split("\r\n");
      const rest = head.subarray(end + 4);
      // An interim response (100 Continue) is passed on and the real one is still to come.
      if (/^HTTP\/1\.[01] 1\d\d/.test(lines[0]!)) {
        client.write(head.subarray(0, end + 4));
        head = Buffer.alloc(0);
        if (rest.length) onData(rest);
        return;
      }
      upstream.off("data", onData);
      upstream.off("end", onEnd);
      const headers = lines.filter((l) => !/^(connection|keep-alive):/i.test(l));
      client.write([...headers, "Connection: close"].join("\r\n") + "\r\n\r\n", "latin1");
      if (rest.length) client.write(rest);
      upstream.pipe(client);
    };
    const onEnd = () => client.end(head);
    upstream.on("data", onData);
    upstream.on("end", onEnd);
  }

  const server = createServer((client) => {
    track(client);
    let head = Buffer.alloc(0);
    const onData = async (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf("\r\n\r\n");
      if (end < 0) {
        if (head.length > 16_384) client.destroy();
        return;
      }
      client.off("data", onData);
      client.pause();
      try {
        const lines = head.subarray(0, end).toString("latin1").split("\r\n");
        const [method = "", target = "", version = "HTTP/1.1"] = lines[0]!.split(" ");
        const rest = head.subarray(end + 4);
        const tunnel = method === "CONNECT";
        const url = new URL(tunnel ? "http://" + target : target);
        if (!tunnel && url.protocol !== "http:") throw new Error("protocol_refused");
        const port = Number(tunnel ? (target.split(":").pop() ?? 443) : url.port || 80);
        const upstream = await open(url.hostname.replace(/^\[|\]$/g, ""), port);
        if (tunnel) client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        else {
          // One request per connection: a reused socket must not skip the address check.
          const headers = lines.slice(1).filter((l) => !/^(proxy-)?connection:/i.test(l));
          upstream.write(
            `${method} ${url.pathname}${url.search} ${version}\r\n` +
              [...headers, "Connection: close"].join("\r\n") +
              "\r\n\r\n",
          );
        }
        if (rest.length) upstream.write(rest);
        if (tunnel) upstream.pipe(client);
        else pipeClosing(upstream, client);
        client.pipe(upstream);
        client.resume();
      } catch {
        client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      }
    };
    client.on("data", onData);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("egress_unavailable");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((done) => {
        for (const s of sockets) s.destroy();
        server.close(() => done());
      }),
  };
}
