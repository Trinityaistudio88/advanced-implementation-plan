/** Rules for Web Push subscriptions, shared by the browser and the server. */
export interface PushSubscriptionData {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** The server calls these addresses, so only the browser vendors' push services are accepted:
 * a customer must not be able to point the sender at anything else. */
const SERVICES = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1000) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      SERVICES.some((s) => s.test(url.hostname))
    );
  } catch {
    return false;
  }
}

/** Accepts the shape of `PushSubscription.toJSON()`. */
export function parseSubscription(raw: unknown): PushSubscriptionData | null {
  if (!raw || typeof raw !== "object") return null;
  const { endpoint, keys } = raw as { endpoint?: unknown; keys?: Record<string, unknown> };
  const p256dh = keys?.["p256dh"];
  const auth = keys?.["auth"];
  if (!isPushEndpoint(endpoint)) return null;
  // A P-256 point is 65 bytes and the shared secret 16.
  if (typeof p256dh !== "string" || p256dh.length !== 87 || !BASE64URL.test(p256dh)) return null;
  if (typeof auth !== "string" || auth.length !== 22 || !BASE64URL.test(auth)) return null;
  return { endpoint, p256dh, auth };
}
