import type { SQL } from "bun";
import { createPrivateKey, sign } from "node:crypto";
import { seal, unseal } from "./connections";
import { scoped } from "./gateway";
import { heldSince } from "./inbox-preferences";
import { lockWorkspace } from "./studio-policy";
import type { OperationIdentity } from "./operations";

export function nativePushConfig(env: Record<string, string | undefined> = Bun.env) {
  const key = env["TRINITY_NATIVE_PUSH_VAULT_KEY"] ?? "";
  const project = env["TRINITY_FCM_PROJECT_ID"] ?? "";
  return /^[a-f0-9]{64}$/i.test(key) && /^[a-z][a-z0-9-]{5,29}$/.test(project)
    ? { key, project }
    : null;
}
export type NativePushConfig = { key: string; project: string; platform?: "ios-native" };
type Config = NativePushConfig;
export function validApnsToken(value: unknown): value is string {
  return typeof value === "string" && /^(?:[a-f0-9]{2}){16,256}$/i.test(value);
}
const acceptsToken = (config: Config, value: unknown): value is string =>
  config.platform === "ios-native" ? validApnsToken(value) : validFcmToken(value);
export function validFcmToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_:.~-]{32,4096}$/.test(value);
}
const bind = (who: OperationIdentity, id: string, config: Config) => ({
  ...who,
  provider: (config.platform === "ios-native" ? "native-apns:" : "native-fcm:") + config.project,
  version: id,
});
export async function registerNativePush(
  tx: SQL,
  who: OperationIdentity,
  id: string,
  raw: unknown,
  config: Config | null = nativePushConfig(),
) {
  if (!config) return false;
  if (!acceptsToken(config, raw)) return false;
  const sealed = await seal(config.key, bind(who, id, config), raw);
  await tx`UPDATE companion_devices SET push_nonce=${sealed.nonce},push_ciphertext=${sealed.ciphertext},push_project=${config.project},push_registered_at=now() WHERE id=${id}`;
  return true;
}
export async function clearNativePush(tx: SQL, id: string) {
  await tx`UPDATE companion_devices SET push_nonce=NULL,push_ciphertext=NULL,push_project=NULL,push_registered_at=NULL WHERE id=${id}`;
}
export async function scrubNativePush(tx: SQL) {
  await tx`UPDATE companion_devices d SET push_nonce=NULL,push_ciphertext=NULL,push_project=NULL,push_registered_at=NULL
    WHERE d.push_ciphertext IS NOT NULL AND (d.revoked_at IS NOT NULL OR d.expires_at<=now() OR NOT EXISTS
    (SELECT 1 FROM sessions s WHERE s.id=d.session_id AND s.customer_id=d.customer_id AND s.revoked_at IS NULL AND s.expires_at>now()))`;
}

export type NativeSend = (token: string) => Promise<"sent" | "gone" | "unavailable">;
/** At-most-once private request nudge. The pending request remains the durable record. */
export async function nativePushPending(
  db: SQL,
  who: OperationIdentity,
  config: Config,
  send: NativeSend,
  at = new Date(),
) {
  const job = await scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    await scrubNativePush(tx);
    if (!w?.tier || w.paused || (await heldSince(tx, at))) return [];
    return tx`WITH candidates AS (
      SELECT r.id FROM companion_requests r JOIN companion_devices d ON d.id=r.device_id
      JOIN sessions s ON s.id=d.session_id AND s.customer_id=d.customer_id
      WHERE r.status='pending' AND r.expires_at>now() AND r.native_push_claimed_at IS NULL
      AND d.platform=${config.platform ?? "android-native"} AND d.push_project=${config.project} AND d.push_ciphertext IS NOT NULL
      AND d.push_registered_at<=r.created_at AND d.revoked_at IS NULL AND d.expires_at>now()
      AND s.revoked_at IS NULL AND s.expires_at>now()
      ORDER BY r.created_at LIMIT 20 FOR UPDATE OF r SKIP LOCKED
    ) UPDATE companion_requests r SET native_push_claimed_at=now()
      FROM candidates c, companion_devices d WHERE r.id=c.id AND d.id=r.device_id
      RETURNING r.id,d.id AS device_id,d.push_nonce,d.push_ciphertext`;
  });
  let delivered = 0;
  const seen = new Set<string>();
  for (const item of job) {
    if (seen.has(item.device_id)) continue;
    seen.add(item.device_id);
    const active = await scoped(db, who, async (tx) => {
      const w = await lockWorkspace(tx, who);
      if (!w?.tier || w.paused || (await heldSince(tx, new Date()))) return false;
      const [row] =
        await tx`SELECT r.id FROM companion_requests r JOIN companion_devices d ON d.id=r.device_id
        JOIN sessions s ON s.id=d.session_id AND s.customer_id=d.customer_id
        WHERE r.id=${item.id} AND r.status='pending' AND r.expires_at>now() AND d.id=${item.device_id}
        AND d.revoked_at IS NULL AND d.expires_at>now() AND d.push_ciphertext=${item.push_ciphertext}
        AND s.revoked_at IS NULL AND s.expires_at>now()`;
      return !!row;
    });
    if (!active) continue;
    let result: Awaited<ReturnType<NativeSend>> = "unavailable";
    try {
      const token = await unseal(
        config.key,
        bind(who, item.device_id, config),
        item.push_nonce,
        item.push_ciphertext,
      );
      if (acceptsToken(config, token)) result = await send(token);
    } catch {
      // Never log token, provider reply or request content. No ambiguous retry.
    }
    if (result === "sent") delivered++;
    if (result === "gone") {
      await scoped(db, who, async (tx) => {
        await tx`UPDATE companion_devices SET push_nonce=NULL,push_ciphertext=NULL,push_project=NULL,push_registered_at=NULL
          WHERE id=${item.device_id} AND push_ciphertext=${item.push_ciphertext}`;
      });
    }
  }
  return delivered;
}

const oauth = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/firebase.messaging";
export function fcmCredentials(env: Record<string, string | undefined> = Bun.env) {
  const config = nativePushConfig(env);
  if (!config) return null;
  try {
    const account = JSON.parse(env["TRINITY_FCM_SERVICE_ACCOUNT_JSON"] ?? "");
    if (
      account.type !== "service_account" ||
      account.project_id !== config.project ||
      typeof account.client_email !== "string" ||
      !/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.iam\.gserviceaccount\.com$/.test(account.client_email) ||
      typeof account.private_key !== "string"
    )
      return null;
    const key = createPrivateKey(account.private_key);
    if (key.asymmetricKeyType !== "rsa" || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048)
      return null;
    return { ...config, email: account.client_email as string, privateKey: key };
  } catch {
    return null;
  }
}
/** OAuth and send endpoints are fixed. No notification contains a request ID, link, or content. */
export function fcmSender(
  config: NonNullable<ReturnType<typeof fcmCredentials>>,
  request: typeof fetch = fetch,
): NativeSend {
  let cached: { access: string; until: number } | null = null;
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return async (token) => {
    if (!validFcmToken(token)) return "unavailable";
    try {
      const now = Math.floor(Date.now() / 1000);
      if (!cached || cached.until <= now + 60) {
        const unsigned =
          part({ alg: "RS256", typ: "JWT" }) +
          "." +
          part({ iss: config.email, scope, aud: oauth, iat: now, exp: now + 3600 });
        const assertion =
          unsigned +
          "." +
          sign("RSA-SHA256", Buffer.from(unsigned), config.privateKey).toString("base64url");
        const auth = await request(oauth, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion,
          }),
        });
        if (!auth.ok) return "unavailable";
        const data = await auth.json();
        if (typeof data.access_token !== "string" || !Number.isFinite(data.expires_in))
          return "unavailable";
        cached = { access: data.access_token, until: now + Math.min(3600, data.expires_in) };
      }
      const response = await request(
        "https://fcm.googleapis.com/v1/projects/" + config.project + "/messages:send",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: { authorization: "Bearer " + cached.access, "content-type": "application/json" },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: "JARVIS", body: "Open JARVIS to review a device request." },
              android: {
                ttl: "60s",
                priority: "NORMAL",
                notification: { channel_id: "jarvis_requests" },
              },
            },
          }),
        },
      );
      if (response.ok) return "sent";
      if (response.status === 401) cached = null;
      if (response.status === 404) {
        const data = await response.json();
        if (
          data?.error?.details?.some((d: { errorCode?: string }) => d.errorCode === "UNREGISTERED")
        )
          return "gone";
      }
      return "unavailable";
    } catch {
      return "unavailable";
    }
  };
}
