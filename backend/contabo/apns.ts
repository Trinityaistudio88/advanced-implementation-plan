import { createPrivateKey, sign } from "node:crypto";
import { connect } from "node:http2";
import { validApnsToken, type NativePushConfig, type NativeSend } from "./native-push";

const origin = "https://api.sandbox.push.apple.com";
const topic = "studio.trinity.jarvis.companion";

export function apnsConfig(
  env: Record<string, string | undefined> = Bun.env,
): NativePushConfig | null {
  const key = env["TRINITY_NATIVE_PUSH_VAULT_KEY"] ?? "";
  return env["TRINITY_APNS_SANDBOX_ENABLED"] === "true" && /^[a-f0-9]{64}$/i.test(key)
    ? { key, project: "sandbox:" + topic, platform: "ios-native" }
    : null;
}
export function apnsCredentials(env: Record<string, string | undefined> = Bun.env) {
  const config = apnsConfig(env);
  const keyId = env["TRINITY_APNS_KEY_ID"] ?? "";
  const team = env["TRINITY_APNS_TEAM_ID"] ?? "";
  if (!config || !/^[A-Z0-9]{10}$/.test(keyId) || !/^[A-Z0-9]{10}$/.test(team)) return null;
  try {
    const privateKey = createPrivateKey(env["TRINITY_APNS_PRIVATE_KEY"] ?? "");
    if (
      privateKey.asymmetricKeyType !== "ec" ||
      privateKey.asymmetricKeyDetails?.namedCurve !== "prime256v1"
    )
      return null;
    return { ...config, team, keyId, privateKey };
  } catch {
    return null;
  }
}

type Headers = Record<string, string>;
type Send = (path: string, headers: Headers, body: string) => Promise<number>;
/** APNs requires TLS + HTTP/2. No arbitrary origin, redirects, or remote response content is used. */
const transport: Send = (path, headers, body) =>
  new Promise((resolve) => {
    const client = connect(origin);
    let settled = false;
    const finish = (status: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.destroy();
      resolve(status);
    };
    const timer = setTimeout(() => finish(0), 10000);
    client.on("error", () => finish(0));
    try {
      const stream = client.request({ ":method": "POST", ":path": path, ...headers });
      let status = 0;
      stream.on("response", (response) => {
        status = Number(response[":status"]);
      });
      stream.on("error", () => finish(0));
      stream.on("end", () => finish(status));
      stream.on("close", () => finish(status));
      stream.resume();
      stream.end(body);
    } catch {
      finish(0);
    }
  });

/** Sandbox only; a short-lived private nudge never carries request text, a link or account data. */
export function apnsSender(
  config: NonNullable<ReturnType<typeof apnsCredentials>>,
  send: Send = transport,
): NativeSend {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  let cached: { jwt: string; at: number } | null = null;
  return async (token) => {
    if (!validApnsToken(token)) return "unavailable";
    try {
      const now = Math.floor(Date.now() / 1000);
      if (!cached || cached.at + 40 * 60 <= now) {
        const unsigned =
          part({ alg: "ES256", kid: config.keyId }) + "." + part({ iss: config.team, iat: now });
        const signature = sign("sha256", Buffer.from(unsigned), {
          key: config.privateKey,
          dsaEncoding: "ieee-p1363",
        });
        cached = { jwt: unsigned + "." + signature.toString("base64url"), at: now };
      }
      const status = await send(
        "/3/device/" + token.toLowerCase(),
        {
          authorization: "bearer " + cached.jwt,
          "apns-topic": topic,
          "apns-push-type": "alert",
          "apns-priority": "5",
          "apns-expiration": String(now + 60),
          "content-type": "application/json",
        },
        JSON.stringify({
          aps: { alert: { title: "JARVIS", body: "Open JARVIS to review a device request." } },
        }),
      );
      if (status === 200) return "sent";
      if (status === 410) return "gone";
      if (status === 403) cached = null;
      return "unavailable";
    } catch {
      return "unavailable";
    }
  };
}
