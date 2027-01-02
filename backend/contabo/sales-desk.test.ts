// Live selling and the owner's key desk, against the real database and real signature checks.
// The processor is a stand-in: no Stripe account is contacted and no money moves.
import { expect, test } from "bun:test";
import { productBySku } from "../../src/domain/pricing";
import { hashActivationToken } from "../../src/server/activation.server";
import { accessKeys } from "./access-keys";
import { processActivationDelivery } from "./activation-delivery";
import { keyAdmin } from "./admin";
import { commerce } from "./commerce";
import { publicSales } from "./public-sales";
import { stripeSettings } from "./stripe-settings";
import { db, setupStudioEnvironment } from "./studio-testkit";

setupStudioEnvironment();

const SECRET = "live-unit-webhook-secret";
const PASS = "correct horse battery staple";
const OWNER = "owner@desk.invalid";
const address = () => crypto.randomUUID() + "@buyer.invalid";
const mail: { email: string; accessKey: string; plan: string }[] = [];
const keys = accessKeys({
  db,
  secret: "test-only-access-key-secret-0123456789",
  deliveryUrl: "https://mail.invalid/send",
  deliveryToken: "t",
  appUrl: "https://app.invalid",
  send: (async (_url: unknown, init?: RequestInit) => {
    mail.push(JSON.parse(String(init?.body)));
    return new Response("", { status: 200 });
  }) as typeof fetch,
});

const sessions = new Map<string, { id: string; customer: string; pi: string; paid: boolean }>();
let success = "";
const amount = productBySku("TRI-PRO")!.price.amount;
async function stripe(path: string, form?: URLSearchParams) {
  const parts = path.split("?")[0]!.split("/");
  if (parts[0] === "customers") return { id: "cus_" + crypto.randomUUID() };
  if (parts[0] === "payment_intents")
    return {
      livemode: true,
      latest_charge: { refunded: false, disputed: false, amount_refunded: 0 },
    };
  if (form) {
    const id = "cs_" + crypto.randomUUID().replaceAll("-", "");
    success = form.get("success_url")!;
    sessions.set(id, { id, customer: form.get("customer")!, pi: "pi_" + id, paid: false });
    return { id, livemode: true, url: "https://checkout.stripe.invalid/" + id };
  }
  const s = sessions.get(parts[2]!)!;
  if (parts[3] === "line_items")
    return { data: [{ price: { id: "price_TRI-PRO" }, quantity: 1, amount_subtotal: amount }] };
  return {
    id: s.id,
    customer: s.customer,
    payment_intent: s.pi,
    livemode: true,
    currency: "usd",
    amount_total: amount,
    payment_status: s.paid ? "paid" : "unpaid",
  };
}
const sales = commerce({
  db,
  stripe,
  enabled: true,
  livemode: true,
  webhookSecret: SECRET,
  priceIds: { "TRI-PRO": "price_TRI-PRO" },
  appUrl: "https://app.invalid",
  creditPacks: false,
  ghlSecret: "",
});

async function webhook(sessionId: string, livemode: boolean) {
  const body = JSON.stringify({
    id: "evt_" + crypto.randomUUID().replaceAll("-", ""),
    type: "checkout.session.completed",
    livemode,
    data: { object: { id: sessionId } },
  });
  const t = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + body));
  return sales.intake(
    new Request("https://api.invalid/v1/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": `t=${t},v1=${Buffer.from(mac).toString("hex")}` },
      body,
    }),
  );
}
const post = (body: object) =>
  new Request("https://api.invalid/v1/x", { method: "POST", body: JSON.stringify(body) });

test("only the keys of the switched mode are used", () => {
  const env = {
    PUBLIC_APP_URL: "https://app.invalid",
    STRIPE_TEST_SECRET: "sk_test_a",
    STRIPE_TEST_WEBHOOK_SECRET: "w",
    STRIPE_LIVE_SECRET: "rk_live_b",
    STRIPE_LIVE_WEBHOOK_SECRET: "w",
  };
  expect(stripeSettings(env)).toMatchObject({ live: false, key: "sk_test_a", enabled: true });
  expect(stripeSettings({ ...env, TRINITY_LIVE_SALES: "true" })).toMatchObject({
    live: true,
    key: "rk_live_b",
    enabled: true,
  });
  // A test key in the live slot never sells.
  expect(
    stripeSettings({ ...env, TRINITY_LIVE_SALES: "true", STRIPE_LIVE_SECRET: "sk_test_a" }).enabled,
  ).toBe(false);
});

test("a live purchase without an account ends with the plan and the key in the inbox", async () => {
  const email = address();
  const store = publicSales({ db, checkout: sales.checkout, open: true, live: true });
  const res = await store.buy(post({ email, tier: "pro" }));
  const body = await res.json();
  expect([res.status, body.code]).toEqual([201, "checkout_created"]);
  expect(success).toBe("https://app.invalid/offer?paid=1");
  const session = sessions.get(body.url.split("/").pop())!;
  session.paid = true;

  expect((await webhook(session.id, false)).status).toBe(403);
  expect(await (await webhook(session.id, true)).json()).toEqual({ code: "applied" });
  while ((await processActivationDelivery(db, keys.deliver)) !== "idle");
  const sent = mail.find((m) => m.email === email)!;
  expect(sent.plan).toBe("pro");
  const device = await hashActivationToken(crypto.randomUUID());
  expect(await keys.redeem(sent.accessKey, device)).toBe("authenticated");
  // Once they own a plan, a stranger typing their address learns and changes nothing more.
  expect((await store.buy(post({ email, tier: "omni" }))).status).toBe(409);
});

test("the public store refuses bad input, floods and an unfinished setup", async () => {
  let started = 0;
  const checkout = async () => (started++, new Response("{}"));
  const closed = publicSales({ db, checkout, open: false, live: false });
  expect((await closed.buy(post({ email: address(), tier: "pro" }))).status).toBe(503);
  const store = publicSales({ db, checkout, open: true, live: false });
  expect((await store.buy(post({ email: "nope", tier: "pro" }))).status).toBe(400);
  expect((await store.buy(post({ email: address(), tier: "gold" }))).status).toBe(400);
  const email = address();
  for (let i = 0; i < 5; i++) await store.buy(post({ email, tier: "pro" }));
  expect((await store.buy(post({ email, tier: "pro" }))).status).toBe(429);
  expect(started).toBe(5);
});

test("the key desk is invisible without both the address and the passphrase", async () => {
  const req = (extra: object = {}) => post({ passphrase: PASS, action: "list", ...extra });
  const desk = keyAdmin({ db, keys, emails: OWNER, passphrase: PASS, appUrl: "" });
  const off = keyAdmin({ db, keys, emails: OWNER, passphrase: "short", appUrl: "" });
  const status = async (r: Promise<Response | null>) => (await r)!.status;
  expect(await desk(req(), { email: OWNER }, "/v1/memory")).toBeNull();
  expect(await status(desk(req(), { email: "someone@else.invalid" }, "/v1/admin"))).toBe(404);
  expect(await status(off(req(), { email: OWNER }, "/v1/admin"))).toBe(404);
  for (let i = 0; i < 5; i++)
    expect(await status(desk(req({ passphrase: "guess" }), { email: OWNER }, "/v1/admin"))).toBe(
      403,
    );
  // Locked: even the right passphrase waits.
  expect(await status(desk(req(), { email: OWNER }, "/v1/admin"))).toBe(429);
});

test("the owner creates, upgrades, replaces and ends a key from the desk", async () => {
  const desk = keyAdmin({
    db,
    keys,
    emails: ` ${OWNER.toUpperCase()} `,
    passphrase: PASS,
    appUrl: "https://app.invalid",
  });
  const email = address();
  const call = async (action: string, extra: object = {}) => {
    const res = (await desk(
      post({ passphrase: PASS, action, email, ...extra }),
      { email: OWNER },
      "/v1/admin",
    ))!;
    return { status: res.status, ...(await res.json()) };
  };
  const made = await call("create", { tier: "essential" });
  expect(made.tier).toBe("essential");
  expect(made.message).toContain(made.key);
  expect((await call("create", { tier: "pro" })).code).toBe("already_has_plan");
  const up = await call("upgrade", { tier: "omni" });
  expect([up.key, up.tier]).toEqual([made.key, "omni"]);
  expect((await call("upgrade", { tier: "pro" })).code).toBe("not_higher");
  const [found] = (await call("list", { search: email })).customers;
  expect(found).toMatchObject({ email, tier: "omni", paid: false, hasKey: true, devices: 0 });
  expect((await call("send")).status).toBe(200);
  expect((await call("revoke")).status).toBe(200);
  expect((await call("show")).key).not.toBe(made.key);
  expect((await call("end")).status).toBe(200);
  expect((await call("show")).code).toBe("no_active_plan");
});
