import { expect, test } from "bun:test";
import { generateKeyPairSync, verify } from "node:crypto";
import { apnsConfig, apnsCredentials, apnsSender } from "./apns";
import { companion, companionClient } from "./companion";
import { fcmCredentials, fcmSender, nativePushPending } from "./native-push";
import type { PushSubscriptionData } from "../../src/domain/push";
import { scoped } from "./gateway";
import { saveInboxPreferences } from "./inbox-preferences";
import { pushPending, subscribe, unsubscribe } from "./push";
import { db, fixture, later, type Who } from "./studio-testkit";
import { encrypt, vapidHeader, type VapidKeys } from "./web-push";

const b64 = (v: ArrayBuffer) => Buffer.from(v).toString("base64url");
async function keys(name: "ECDH" | "ECDSA") {
  const pair = await crypto.subtle.generateKey({ name, namedCurve: "P-256" }, true, [
    ...(name === "ECDH" ? (["deriveBits"] as const) : (["sign", "verify"] as const)),
  ]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { pair, publicKey: b64(await crypto.subtle.exportKey("raw", pair.publicKey)), d: jwk.d! };
}

// RFC 8291 section 5. The body matches the independent http_ece implementation.
const RFC_BODY =
  "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";
const RFC = {
  message: "When I grow up, I want to be a watermelon",
  to: {
    endpoint: "https://fcm.googleapis.com/x",
    p256dh:
      "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "BTBZMqHH6r4Tts7J_aSIgg",
  },
  fixed: {
    salt: "DGv6ra1nlYgDCS1FRnbzlw",
    publicKey:
      "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    privateKey: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  },
};

test("encryption reproduces the published Web Push example", async () => {
  const body = Buffer.from(await encrypt(RFC.to, RFC.message, RFC.fixed)).toString("base64url");
  expect(body).toStartWith("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml");
  expect(body).toBe(RFC_BODY);
});

test("the sender identifies itself with a signature the public key verifies", async () => {
  const k = await keys("ECDSA");
  const vapid = { publicKey: k.publicKey, privateKey: k.d, subject: "mailto:a@example.com" };
  const header = await vapidHeader("https://fcm.googleapis.com/fcm/send/1", vapid, 0);
  const [, token = ""] = /^vapid t=([^,]+), k=/.exec(header)!;
  const [h, p, s] = token.split(".");
  expect(JSON.parse(Buffer.from(p!, "base64url").toString())).toEqual({
    aud: "https://fcm.googleapis.com",
    exp: 43200,
    sub: "mailto:a@example.com",
  });
  const verified = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    k.pair.publicKey,
    Buffer.from(s!, "base64url"),
    new TextEncoder().encode(`${h}.${p}`),
  );
  expect(verified).toBe(true);
});

async function setup() {
  const identity = await fixture();
  const [session] = await db`INSERT INTO sessions(hash,customer_id,expires_at)
    VALUES(${crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "")},${identity.customer_id},now()+interval '7 days') RETURNING id`;
  const who = { ...identity, session_id: session.id as string };
  const k = await keys("ECDSA");
  const vapid: VapidKeys = {
    publicKey: k.publicKey,
    privateKey: k.d,
    subject: "mailto:a@example.com",
  };
  const device = await keys("ECDH");
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/" + crypto.randomUUID(),
    keys: {
      p256dh: device.publicKey,
      auth: b64(crypto.getRandomValues(new Uint8Array(16)).buffer),
    },
  };
  const sent: { to: PushSubscriptionData; message: { title: string; body?: string } }[] = [];
  let status = 201;
  const push = (at?: Date) =>
    pushPending(
      db,
      who,
      vapid,
      async (to, message) => (sent.push({ to, message: JSON.parse(message) }), status),
      at,
    );
  const join = () => scoped(db, who, async (tx) => subscribe(tx, who, vapid, subscription));
  return { who, vapid, subscription, sent, push, join, answer: (n: number) => (status = n) };
}
const notify = (who: Who, title: string) =>
  scoped(
    db,
    who,
    async (
      tx,
    ) => tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body)
      VALUES(${who.customer_id},${who.workspace_id},'personal',${crypto.randomUUID()},${title},'private text')`,
  );
const devices = (who: Who) =>
  scoped(db, who, async (tx) => tx`SELECT ciphertext FROM push_subscriptions`);

test("renewal follows a new sign-in but never turns notifications on", async () => {
  const s = await setup();
  const renew = () =>
    scoped(db, s.who, async (tx) =>
      subscribe(tx, s.who, s.vapid, { ...s.subscription, renew: true }),
    );
  expect((await renew()).code).toBe("not_subscribed");
  expect(await devices(s.who)).toHaveLength(0);
  await s.join();
  await db`UPDATE sessions SET revoked_at=now() WHERE id=${s.who.session_id}`;
  const [next] = await db`INSERT INTO sessions(hash,customer_id,expires_at)
    VALUES(${crypto.randomUUID().replaceAll("-", "").repeat(2)},${s.who.customer_id},now()+interval '7 days') RETURNING id`;
  s.who.session_id = next.id;
  await Bun.sleep(5);
  expect((await renew()).code).toBe("subscribed");
  await notify(s.who, "After signing in again");
  expect(await s.push()).toBe(1);
});

test("a notice reaches the device once, without its text, and nothing older floods it", async () => {
  const s = await setup();
  await notify(s.who, "Before subscribing");
  await Bun.sleep(5);
  expect((await s.join()).code).toBe("subscribed");
  expect((await s.join()).code).toBe("subscribed");
  expect(await devices(s.who)).toHaveLength(1);
  expect((await devices(s.who))[0].ciphertext).not.toContain("fcm");
  await notify(s.who, "Approval waiting");
  expect(await s.push()).toBe(1);
  expect(await s.push()).toBe(0);
  expect(s.sent.map((m) => m.message)).toEqual([{ title: "TRINITY", body: "1 new notification" }]);
  expect(s.sent[0]!.to.endpoint).toBe(s.subscription.endpoint);
  for (let i = 0; i < 5; i++) await notify(s.who, "n" + i);
  await s.push();
  expect(s.sent.at(-1)!.message).toEqual({ title: "TRINITY", body: "5 new notifications" });
});

test("quiet hours hold the push until they end", async () => {
  const s = await setup();
  await s.join();
  const now = new Date();
  const clock = (ms: number) => new Date(now.getTime() + ms).toISOString().slice(11, 16);
  await scoped(db, s.who, async (tx) =>
    saveInboxPreferences(tx, s.who, {
      timezone: "UTC",
      quietStart: clock(-3_600_000),
      quietEnd: clock(3_600_000),
      digestAt: null,
      emailAfterHours: 0,
    }),
  );
  await notify(s.who, "At night");
  expect(await s.push(now)).toBe(0);
  expect(await s.push(later(2 * 3_600_000))).toBe(1);
});

test("a device the service no longer knows is removed, and so is one turned off", async () => {
  const s = await setup();
  await s.join();
  s.answer(410);
  await notify(s.who, "a");
  await s.push();
  expect(await devices(s.who)).toHaveLength(0);
  await s.join();
  await scoped(db, s.who, async (tx) => unsubscribe(tx, s.subscription.endpoint));
  expect(await devices(s.who)).toHaveLength(0);
});

test("another workspace never sees a subscription", async () => {
  const s = await setup();
  await s.join();
  expect(await devices(await fixture())).toHaveLength(0);
});
test("revoked or expired sessions cannot receive or re-register push subscriptions", async () => {
  const s = await setup();
  await s.join();
  await db`UPDATE sessions SET revoked_at=now() WHERE id=${s.who.session_id}`;
  await notify(s.who, "Private title");
  expect(await s.push()).toBe(0);
  expect((await s.join()).code).toBe("authentication_required");
  const expired = await setup();
  await expired.join();
  await db`UPDATE sessions SET expires_at=now()-interval '1 second' WHERE id=${expired.who.session_id}`;
  await notify(expired.who, "Private title");
  expect(await expired.push()).toBe(0);
});

test("native device notifications require opt-in, encrypt tokens and stop on revocation", async () => {
  const a = await fixture();
  const b = await fixture();
  const [session] = await db`INSERT INTO sessions(hash,customer_id,expires_at)
    VALUES(${crypto.randomUUID().replaceAll("-", "").repeat(2)},${a.customer_id},now()+interval '1 hour') RETURNING id`;
  const owner = { ...a, session_id: session.id };
  const config = { key: "c".repeat(64), project: "jarvis-fixture" };
  const control = async (suffix: string, body: object) => {
    const path = "/v1/companion/owner/" + suffix;
    return (await companion(
      db,
      new Request("https://test.invalid" + path, {
        method: "POST",
        body: JSON.stringify(body),
      }),
      owner,
      path,
    ))!;
  };
  const client = async (suffix: string, body: object) => {
    const path = "/v1/companion/client/" + suffix;
    return (await companionClient(
      db,
      new Request("https://test.invalid" + path, {
        method: "POST",
        body: JSON.stringify(body),
      }),
      path,
      undefined,
      config,
    ))!;
  };
  const created = await (await control("pair", { label: "Phone", consent: true })).json();
  const paired = await (
    await client("pair", {
      credential: created.pairingCode,
      platform: "android-native",
      consent: true,
    })
  ).json();
  const credential = paired.credential;
  const id = credential.split(".")[2];
  const token = "synthetic-token:" + crypto.randomUUID();
  expect((await client("push/register", { credential, token })).status).toBe(403);
  expect((await client("push/register", { credential, token, consent: true })).status).toBe(201);
  await scoped(db, a, async (tx) => {
    const [row] = await tx`SELECT push_ciphertext FROM companion_devices WHERE id=${id}`;
    expect(row.push_ciphertext).not.toContain(token);
  });
  const queue = () =>
    control("send", {
      deviceId: id,
      kind: "note",
      payload: "private note",
      consent: true,
      requestId: crypto.randomUUID(),
    });
  expect((await queue()).status).toBe(201);
  const captured: string[] = [];
  const send = async (value: string) => {
    captured.push(value);
    return "sent" as const;
  };
  expect(await nativePushPending(db, b, config, send)).toBe(0);
  expect(await nativePushPending(db, a, config, send)).toBe(1);
  expect(captured).toEqual([token]);
  expect(await nativePushPending(db, a, config, send)).toBe(0);
  expect((await queue()).status).toBe(201);
  expect((await control("revoke", { id })).status).toBe(200);
  expect(await nativePushPending(db, a, config, send)).toBe(0);
  await scoped(db, a, async (tx) => {
    const [row] = await tx`SELECT push_ciphertext FROM companion_devices WHERE id=${id}`;
    expect(row.push_ciphertext).toBeNull();
  });
});

test("FCM sender uses fixed OAuth and send endpoints, caches access and sends generic content", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const config = fcmCredentials({
    TRINITY_NATIVE_PUSH_VAULT_KEY: "d".repeat(64),
    TRINITY_FCM_PROJECT_ID: "jarvis-fixture",
    TRINITY_FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
      type: "service_account",
      project_id: "jarvis-fixture",
      client_email: "sender@jarvis-fixture.iam.gserviceaccount.com",
      private_key: privateKey.export({ format: "pem", type: "pkcs8" }),
    }),
  })!;
  expect(config).not.toBeNull();
  const calls: string[] = [];
  const send = fcmSender(config, (async (url: string, init: RequestInit) => {
    calls.push(url);
    expect(init.redirect).toBe("error");
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json({ access_token: "fixture-access", expires_in: 3600 });
    expect(url).toBe("https://fcm.googleapis.com/v1/projects/jarvis-fixture/messages:send");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer fixture-access");
    const body = JSON.parse(String(init.body));
    expect(body.message.notification.body).toBe("Open JARVIS to review a device request.");
    expect(body.message.data).toBeUndefined();
    return Response.json({ name: "fixture" });
  }) as unknown as typeof fetch);
  const token = "synthetic-token:" + crypto.randomUUID();
  expect(await send(token)).toBe("sent");
  expect(await send(token)).toBe("sent");
  expect(calls).toHaveLength(3);
});
test("iOS sandbox device notifications require opt-in, encrypt tokens and stop on revocation", async () => {
  const a = await fixture();
  const b = await fixture();
  const [session] = await db`INSERT INTO sessions(hash,customer_id,expires_at)
    VALUES(${crypto.randomUUID().replaceAll("-", "").repeat(2)},${a.customer_id},now()+interval '1 hour') RETURNING id`;
  const owner = { ...a, session_id: session.id };
  const config = apnsConfig({
    TRINITY_APNS_SANDBOX_ENABLED: "true",
    TRINITY_NATIVE_PUSH_VAULT_KEY: "c".repeat(64),
  })!;
  const control = async (suffix: string, body: object) => {
    const path = "/v1/companion/owner/" + suffix;
    return (await companion(
      db,
      new Request("https://test.invalid" + path, {
        method: "POST",
        body: JSON.stringify(body),
      }),
      owner,
      path,
    ))!;
  };
  const client = async (suffix: string, body: object) => {
    const path = "/v1/companion/client/" + suffix;
    return (await companionClient(
      db,
      new Request("https://test.invalid" + path, {
        method: "POST",
        body: JSON.stringify(body),
      }),
      path,
      undefined,
      undefined,
      config,
    ))!;
  };
  const created = await (await control("pair", { label: "Phone", consent: true })).json();
  const paired = await (
    await client("pair", {
      credential: created.pairingCode,
      platform: "ios-native",
      consent: true,
    })
  ).json();
  const credential = paired.credential;
  const id = credential.split(".")[2];
  const token = "ab".repeat(32);
  expect((await client("push/register", { credential, token })).status).toBe(403);
  expect((await client("push/register", { credential, token, consent: true })).status).toBe(201);
  await scoped(db, a, async (tx) => {
    const [row] = await tx`SELECT push_ciphertext FROM companion_devices WHERE id=${id}`;
    expect(row.push_ciphertext).not.toContain(token);
  });
  const queue = () =>
    control("send", {
      deviceId: id,
      kind: "note",
      payload: "private note",
      consent: true,
      requestId: crypto.randomUUID(),
    });
  expect((await queue()).status).toBe(201);
  const captured: string[] = [];
  const send = async (value: string) => {
    captured.push(value);
    return "sent" as const;
  };
  expect(await nativePushPending(db, b, config, send)).toBe(0);
  expect(await nativePushPending(db, a, config, send)).toBe(1);
  expect(captured).toEqual([token]);
  expect(await nativePushPending(db, a, config, send)).toBe(0);
  expect((await queue()).status).toBe(201);
  expect((await control("revoke", { id })).status).toBe(200);
  expect(await nativePushPending(db, a, config, send)).toBe(0);
  await scoped(db, a, async (tx) => {
    const [row] = await tx`SELECT push_ciphertext FROM companion_devices WHERE id=${id}`;
    expect(row.push_ciphertext).toBeNull();
  });
});

test("APNs sandbox sender signs ES256, uses generic content and removes only unregistered tokens", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const config = apnsCredentials({
    TRINITY_NATIVE_PUSH_VAULT_KEY: "d".repeat(64),
    TRINITY_APNS_SANDBOX_ENABLED: "true",
    TRINITY_APNS_KEY_ID: "A123456789",
    TRINITY_APNS_TEAM_ID: "B123456789",
    TRINITY_APNS_PRIVATE_KEY: String(privateKey.export({ format: "pem", type: "pkcs8" })),
  })!;
  expect(config).not.toBeNull();
  let calls = 0,
    status = 200,
    jwt = "";
  const token = "cd".repeat(32);
  const send = apnsSender(config, async (path, headers, body) => {
    expect(path).toBe("/3/device/" + token);
    expect(headers["apns-topic"]).toBe("studio.trinity.jarvis.companion");
    expect(headers["apns-push-type"]).toBe("alert");
    expect(JSON.parse(body)).toEqual({
      aps: { alert: { title: "JARVIS", body: "Open JARVIS to review a device request." } },
    });
    const current = headers["authorization"]!.slice(7);
    if (calls++) expect(current).toBe(jwt);
    jwt = current;
    const [header, claims, signature] = jwt.split(".");
    expect(JSON.parse(Buffer.from(header!, "base64url").toString())).toEqual({
      alg: "ES256",
      kid: "A123456789",
    });
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString()).iss).toBe("B123456789");
    expect(
      verify(
        "sha256",
        Buffer.from(header + "." + claims),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature!, "base64url"),
      ),
    ).toBe(true);
    return status;
  });
  expect(await send("invalid")).toBe("unavailable");
  expect(await send(token)).toBe("sent");
  status = 410;
  expect(await send(token)).toBe("gone");
  expect(calls).toBe(2);
});
