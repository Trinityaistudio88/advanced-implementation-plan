/**
 * Web Push with WebCrypto only: message encryption (RFC 8291, aes128gcm) and server
 * identification (VAPID, RFC 8292). Written here to avoid adding a package to the server image.
 */
import type { PushSubscriptionData } from "../../src/domain/push";

const text = new TextEncoder();
const bytes = (v: string) => new Uint8Array(Buffer.from(v, "base64url"));
const b64 = (v: ArrayBuffer | Uint8Array) =>
  Buffer.from(v instanceof Uint8Array ? v : new Uint8Array(v)).toString("base64url");
const join = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));
const P256 = { name: "ECDH", namedCurve: "P-256" } as const;

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** A mailto: or https: contact that the push service can use about this sender. */
  subject: string;
}

/** Null when the operator has not configured push, which turns the feature off. */
export function pushConfig(env: Record<string, string | undefined> = Bun.env): VapidKeys | null {
  const publicKey = env["TRINITY_PUSH_VAPID_PUBLIC"] ?? "";
  const privateKey = env["TRINITY_PUSH_VAPID_PRIVATE"] ?? "";
  const subject = env["TRINITY_PUSH_SUBJECT"] ?? "";
  const valid =
    bytes(publicKey).length === 65 &&
    bytes(privateKey).length === 32 &&
    /^(mailto:|https:\/\/)/.test(subject);
  return valid ? { publicKey, privateKey, subject } : null;
}

/** A private key with its public point as a JWK, the only form WebCrypto imports. */
function privateJwk(publicKey: string, privateKey: string): JsonWebKey {
  const point = bytes(publicKey);
  return {
    kty: "EC",
    crv: "P-256",
    d: privateKey,
    x: b64(point.slice(1, 33)),
    y: b64(point.slice(33, 65)),
  };
}

type Bytes = Uint8Array<ArrayBuffer>;
async function hkdf(salt: Bytes, secret: ArrayBuffer | Bytes, info: Bytes, size: number) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, size * 8),
  );
}

/** `fixed` lets a test reproduce a known message; real sends always use fresh values. */
export async function encrypt(
  to: PushSubscriptionData,
  message: string,
  fixed?: { salt: string; publicKey: string; privateKey: string },
) {
  let pair: { publicKey: Bytes; privateKey: CryptoKey };
  if (fixed) {
    pair = {
      publicKey: bytes(fixed.publicKey),
      privateKey: await crypto.subtle.importKey(
        "jwk",
        privateJwk(fixed.publicKey, fixed.privateKey),
        P256,
        false,
        ["deriveBits"],
      ),
    };
  } else {
    const made = await crypto.subtle.generateKey(P256, false, ["deriveBits"]);
    pair = {
      publicKey: new Uint8Array(await crypto.subtle.exportKey("raw", made.publicKey)),
      privateKey: made.privateKey,
    };
  }
  const receiver = bytes(to.p256dh);
  const receiverKey = await crypto.subtle.importKey("raw", receiver, P256, false, []);
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: receiverKey },
    pair.privateKey,
    256,
  );
  const ikm = await hkdf(
    bytes(to.auth),
    shared,
    join(text.encode("WebPush: info\0"), receiver, pair.publicKey),
    32,
  );
  const salt = fixed ? bytes(fixed.salt) : crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, text.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, text.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    key,
    // One record; 0x02 marks it as the last.
    join(text.encode(message), new Uint8Array([2])),
  );
  return join(
    salt,
    new Uint8Array([0, 0, 16, 0, pair.publicKey.length]),
    pair.publicKey,
    new Uint8Array(sealed),
  );
}

export async function vapidHeader(endpoint: string, vapid: VapidKeys, now = Date.now()) {
  const part = (v: object) => b64(text.encode(JSON.stringify(v)));
  const unsigned =
    part({ typ: "JWT", alg: "ES256" }) +
    "." +
    part({
      aud: new URL(endpoint).origin,
      exp: Math.floor(now / 1000) + 12 * 3600,
      sub: vapid.subject,
    });
  const key = await crypto.subtle.importKey(
    "jwk",
    privateJwk(vapid.publicKey, vapid.privateKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    text.encode(unsigned),
  );
  return `vapid t=${unsigned}.${b64(signature)}, k=${vapid.publicKey}`;
}

export type Send = (to: PushSubscriptionData, message: string) => Promise<number>;

/** Returns the push service's status, or 0 when it could not be reached. */
export const sender =
  (vapid: VapidKeys, request: typeof fetch = fetch): Send =>
  async (to, message) => {
    try {
      const response = await request(to.endpoint, {
        method: "POST",
        headers: {
          authorization: await vapidHeader(to.endpoint, vapid),
          "content-encoding": "aes128gcm",
          "content-type": "application/octet-stream",
          ttl: "86400",
        },
        body: await encrypt(to, message),
        // A redirect would leave the accepted push services.
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      return response.status;
    } catch {
      return 0;
    }
  };
