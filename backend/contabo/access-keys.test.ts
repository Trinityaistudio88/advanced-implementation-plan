import { expect, test } from "bun:test";
import { accessKeys, KEY_DEVICE_LIMIT } from "./access-keys";
import { db, fixture, setupStudioEnvironment } from "./studio-testkit";

setupStudioEnvironment();

const SECRET = "test-only-access-key-secret-0123456789";
const hash = () => crypto.randomUUID().replaceAll("-", "").padEnd(64, "0");

async function buyer(tier: "essential" | "pro" | "omni" | null = "pro") {
  const who = await fixture();
  await db`UPDATE workspaces SET tier=${tier},license_expires_at=NULL WHERE id=${who.workspace_id}`;
  const [c] = await db`SELECT email FROM customers WHERE id=${who.customer_id}`;
  return { ...who, email: c.email as string };
}

function keys(status = 200) {
  const sent: Record<string, string>[] = [];
  const service = accessKeys({
    db,
    secret: SECRET,
    deliveryUrl: "https://mail.invalid/send",
    deliveryToken: "t",
    appUrl: "https://app.invalid",
    send: (async (_url: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response("", { status });
    }) as typeof fetch,
  });
  return { ...service, sent };
}

const active = async (customerId: string) =>
  (
    await db`SELECT hash FROM sessions WHERE customer_id=${customerId}
      AND key_signed_in_at IS NOT NULL AND revoked_at IS NULL AND expires_at>now()`
  ).map((r: { hash: string }) => r.hash);

test("a paying customer is sent the link, the plan and a key that signs a device in", async () => {
  const k = keys();
  const who = await buyer("pro");
  expect(await k.deliver(who.email)).toBe("sent");
  expect(await k.deliver(who.email)).toBe("sent");
  const [first, again] = k.sent;
  expect(first).toMatchObject({
    kind: "access_key",
    plan: "pro",
    installUrl: "https://app.invalid/get",
  });
  expect(first!["accessKey"]).toMatch(/^TRI(-[0-9A-Z]{5}){5}$/);
  expect(again!["accessKey"]).toBe(first!["accessKey"]);
  const typed = first!["accessKey"]!.toLowerCase().replaceAll("-", " ");
  expect(await k.redeem(typed, hash())).toBe("authenticated");
  const [row] = await db`SELECT hash FROM access_keys WHERE workspace_id=${who.workspace_id}`;
  expect(row.hash).not.toContain(first!["accessKey"]);
});

test("an upgrade keeps the key; a refund stops new devices", async () => {
  const k = keys();
  const who = await buyer("essential");
  const first = (await k.issue(who.email))!;
  await db`UPDATE workspaces SET tier='omni' WHERE id=${who.workspace_id}`;
  expect(await k.issue(who.email)).toEqual({ key: first.key, tier: "omni" });
  await db`UPDATE workspaces SET tier=NULL WHERE id=${who.workspace_id}`;
  expect(await k.redeem(first.key, hash())).toBe("access_inactive");
  expect(await k.issue(who.email)).toBeNull();
  expect(await k.deliver(who.email)).toBe("suppressed");
});

test("the device that signed in longest ago is signed out past the limit", async () => {
  const k = keys();
  const who = await buyer();
  const { key } = (await k.issue(who.email))!;
  const devices = Array.from({ length: KEY_DEVICE_LIMIT + 1 }, hash);
  for (const device of devices) expect(await k.redeem(key, device)).toBe("authenticated");
  expect((await active(who.customer_id)).sort()).toEqual(devices.slice(1).sort());
});

test("devices entering the key at once cannot exceed the limit", async () => {
  const k = keys();
  const who = await buyer();
  const { key } = (await k.issue(who.email))!;
  await Promise.all(Array.from({ length: 8 }, () => k.redeem(key, hash())));
  expect(await active(who.customer_id)).toHaveLength(KEY_DEVICE_LIMIT);
});

test("a withdrawn key and its devices stop working, and the replacement differs", async () => {
  const k = keys();
  const who = await buyer();
  const old = (await k.issue(who.email))!.key;
  await k.redeem(old, hash());
  expect(await k.revoke(who.email)).toBe(true);
  expect(await active(who.customer_id)).toHaveLength(0);
  expect(await k.redeem(old, hash())).toBe("invalid_key");
  const next = (await k.issue(who.email))!.key;
  expect(next).not.toBe(old);
  expect(await k.redeem(next, hash())).toBe("authenticated");
});

test("guesses, bad delivery and missing setup grant nothing", async () => {
  const who = await buyer();
  expect(await keys().redeem("TRI-00000-00000-00000-00000-00000", hash())).toBe("invalid_key");
  expect(await keys().redeem({ key: 1 }, hash())).toBe("invalid_key");
  expect(await keys(500).deliver(who.email)).toBe("unavailable");
  const off = accessKeys({ db, secret: "", deliveryUrl: "", deliveryToken: "", appUrl: "" });
  expect(await off.issue(who.email)).toBeNull();
  expect(await off.deliver(who.email)).toBe("not_configured");
});

test("the operator can grant a plan, but never change one that exists", async () => {
  const k = keys();
  const email = `tester-${crypto.randomUUID()}@test.invalid`;
  expect(await k.grant(email, "omni")).toBe("granted");
  expect((await k.issue(email))?.tier).toBe("omni");
  expect(await k.grant(email, "essential")).toBe("already_has_plan");
  expect((await k.issue(email))?.tier).toBe("omni");
});

test("a hand sale moves up or ends; a processor payment is never touched", async () => {
  const k = keys();
  const email = `hand-${crypto.randomUUID()}@test.invalid`;
  expect(await k.manage(email, "pro")).toBe("no_active_plan");
  await k.grant(email, "essential");
  expect(await k.manage(email, "essential")).toBe("not_higher");
  expect(await k.manage(email, "pro")).toBe("upgraded");
  expect((await k.issue(email))?.tier).toBe("pro");
  expect(await k.manage(email, null)).toBe("ended");
  expect(await k.issue(email)).toBeNull();
  const paid = await buyer();
  await db`INSERT INTO checkout_orders(customer_id,workspace_id,skus,price_ids,payment_id,paid_minor,state)
    VALUES(${paid.customer_id},${paid.workspace_id},'["TRI-PRO"]'::jsonb,'{}'::jsonb,${crypto.randomUUID()},4900,'paid')`;
  expect(await k.manage(paid.email, null)).toBe("paid_by_processor");
});

test("an expired recurring lease cannot be converted into an indefinite operator grant", async () => {
  const k = keys();
  const who = await buyer("pro");
  await db`UPDATE workspaces SET license_expires_at=now()-interval '1 minute'
    WHERE id=${who.workspace_id}`;
  await db`INSERT INTO recurring_licenses(subscription_id,customer_id,workspace_id,stripe_customer_id,state)
    VALUES(${"sub_" + crypto.randomUUID()},${who.customer_id},${who.workspace_id},'cus_test','inactive')`;
  expect(await k.grant(who.email, "omni")).toBe("paid_by_processor");
  expect(await k.issue(who.email)).toBeNull();
  const [row] =
    await db`SELECT tier,license_expires_at FROM workspaces WHERE id=${who.workspace_id}`;
  expect(row.tier).toBe("pro");
  expect(row.license_expires_at).not.toBeNull();
});

test("a previously paid account cannot be granted a new permanent plan by hand", async () => {
  const k = keys();
  const who = await buyer(null);
  await db`INSERT INTO checkout_orders(customer_id,workspace_id,skus,price_ids,payment_id,paid_minor,state)
    VALUES(${who.customer_id},${who.workspace_id},'["TRI-PRO"]'::jsonb,'{}'::jsonb,${crypto.randomUUID()},4900,'paid')`;
  expect(await k.grant(who.email, "omni")).toBe("paid_by_processor");
  expect(await k.issue(who.email)).toBeNull();
});
