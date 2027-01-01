// Every purchase path, against the real database and the real webhook verification.
// The processor is a stand-in: no Stripe account is contacted and no money moves.
import { expect, test } from "bun:test";
import { CATALOG, buildOrder, productBySku, type Sku } from "../../src/domain/pricing";
import type { Tier } from "../../src/domain/types";
import { commerce, reconcileSales, type Buyer } from "./commerce";
import { db } from "./studio-testkit";
import { processActivationDelivery } from "./activation-delivery";

const SECRET = "unit-fixture-webhook-secret";
const GHL = "g".repeat(40);
const priceIds = Object.fromEntries(CATALOG.map((p) => [p.sku, "price_" + p.sku]));
const skuOf = (price: string) => price.slice("price_".length) as Sku;

interface Session {
  id: string;
  status: "open" | "complete" | "expired";
  url: string;
  customer: string;
  payment_intent: string | null;
  skus: Sku[];
}
const sessions = new Map<string, Session>();
const intents = new Map<string, Record<string, unknown> & { amount_received: number }>();
const invited: string[] = [];
const uid = () => crypto.randomUUID().replaceAll("-", "");
const amount = (skus: Sku[]) => skus.reduce((n, s) => n + productBySku(s)!.price.amount, 0);

function intent(skus: Sku[], email: string) {
  const id = "pi_" + uid();
  intents.set(id, {
    id,
    livemode: false,
    status: "succeeded",
    currency: "usd",
    amount_received: amount(skus),
    receipt_email: email,
    latest_charge: { id: "ch_" + id, refunded: false, disputed: false, amount_refunded: 0 },
  });
  return id;
}

async function stripe(path: string, form?: URLSearchParams) {
  const [route, query] = path.split("?");
  const parts = route!.split("/");
  if (route === "customers") return { id: "cus_" + uid() };
  if (route === "checkout/sessions" && form) {
    const skus: Sku[] = [];
    for (let i = 0; form.has(`line_items[${i}][price]`); i++)
      skus.push(skuOf(form.get(`line_items[${i}][price]`)!));
    const id = "cs_" + uid();
    const session: Session = {
      id,
      status: "open",
      url: "https://checkout.stripe.com/" + id,
      customer: form.get("customer")!,
      payment_intent: null,
      skus,
    };
    sessions.set(id, session);
    return { ...session, livemode: false };
  }
  if (route === "checkout/sessions") {
    const pi = new URLSearchParams(query).get("payment_intent");
    return { data: [...sessions.values()].filter((s) => s.payment_intent === pi) };
  }
  if (parts[0] === "checkout") {
    const s = sessions.get(parts[2]!)!;
    if (parts[3] === "expire") s.status = "expired";
    if (parts[3] === "line_items")
      return {
        data: s.skus.map((sku) => ({
          price: { id: "price_" + sku },
          quantity: 1,
          amount_subtotal: productBySku(sku)!.price.amount,
        })),
      };
    return {
      ...s,
      livemode: false,
      currency: "usd",
      amount_total: amount(s.skus),
      payment_status: s.status === "complete" ? "paid" : "unpaid",
    };
  }
  if (parts[0] === "payment_intents") return intents.get(parts[1]!);
  if (parts[0] === "charges") {
    const pi = parts[1]!.slice("ch_".length);
    return {
      ...(intents.get(pi)!["latest_charge"] as object),
      livemode: false,
      payment_intent: pi,
    };
  }
  throw new Error("unexpected " + path);
}

const shop = commerce({
  db,
  stripe,
  enabled: true,
  webhookSecret: SECRET,
  priceIds,
  appUrl: "https://unit.test",
  creditPacks: true,
  ghlSecret: GHL,
});

async function webhook(type: string, objectId: string, id = "evt_" + uid()) {
  const body = JSON.stringify({ id, type, livemode: false, data: { object: { id: objectId } } });
  const t = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`));
  const signature = `t=${t},v1=${Buffer.from(mac).toString("hex")}`;
  const res = await shop.intake(
    new Request("https://unit.test/v1/webhooks/stripe", {
      method: "POST",
      body,
      headers: { "stripe-signature": signature },
    }),
  );
  return res.json();
}

async function buyer(): Promise<Buyer> {
  const email = `buyer-${uid()}@unit.test`;
  const [c] = await db`INSERT INTO customers(email) VALUES(${email}) RETURNING id`;
  const [w] = await db`INSERT INTO workspaces(customer_id) VALUES(${c.id}) RETURNING id`;
  return { customer_id: c.id, workspace_id: w.id, email };
}
const owned = async (who: { workspace_id: string }) => {
  const [w] =
    await db`SELECT tier,packs::text AS packs FROM workspaces WHERE id=${who.workspace_id}`;
  return { tier: w.tier as Tier | null, packs: JSON.parse(w.packs) as string[] };
};

interface Choice {
  targetTier: Tier | null;
  packs?: "quickstart"[];
  creditPack?: boolean;
}
/** Checkout, pay, deliver the signed event. Returns the payment reference. */
async function buy(who: Buyer, choice: Choice) {
  const res = await shop.checkout(who, choice);
  expect(res.status).toBe(201);
  const session = sessions.get((await res.json()).url.split("/").pop())!;
  session.status = "complete";
  session.payment_intent = intent(session.skus, who.email);
  expect((await webhook("checkout.session.completed", session.id)).code).toBe("applied");
  return { pi: session.payment_intent, session: session.id };
}

const TIERS: Tier[] = ["essential", "pro", "omni"];
const CHOICES: Choice[] = [null, ...TIERS].flatMap((targetTier) =>
  [false, true].flatMap((pack) =>
    [false, true].map((creditPack) => ({
      targetTier,
      packs: pack ? ["quickstart" as const] : [],
      creditPack,
    })),
  ),
);

test("every combination from every starting tier is granted or refused correctly", async () => {
  let granted = 0;
  let refused = 0;
  for (const start of [null, ...TIERS])
    for (const choice of CHOICES) {
      const who = await buyer();
      if (start) await buy(who, { targetTier: start });
      const quote = buildOrder({
        currentTier: start,
        targetTier: choice.targetTier,
        packs: choice.packs!,
        ownedPacks: [],
        creditPack: choice.creditPack!,
      });
      // A pack or credits need a license, bought now or earlier.
      if (!quote.ok || (!start && !choice.targetTier)) {
        expect((await shop.checkout(who, choice)).status).toBe(409);
        refused++;
        continue;
      }
      const paid = await buy(who, choice);
      expect(await owned(who)).toEqual({
        tier: choice.targetTier ?? start,
        packs: choice.packs!,
      });
      // The same event again, or a second event for the same session, grants nothing more.
      expect((await webhook("checkout.session.completed", paid.session)).code).toBe("duplicate");
      granted++;
    }
  expect([granted, refused]).toEqual([33, 31]);
}, 60_000);

test("a refund revokes what it paid for, and upgrades built on a refunded license", async () => {
  const who = await buyer();
  const base = await buy(who, { targetTier: "essential" });
  const upgrade = await buy(who, { targetTier: "omni", packs: ["quickstart"] });
  const refund = (pi: string) => {
    (intents.get(pi)!["latest_charge"] as { refunded: boolean }).refunded = true;
    return webhook("charge.refunded", "ch_" + pi);
  };
  await refund(upgrade.pi);
  expect(await owned(who)).toEqual({ tier: "essential", packs: [] });
  await refund(base.pi);
  expect(await owned(who)).toEqual({ tier: null, packs: [] });

  const other = await buyer();
  const first = await buy(other, { targetTier: "pro" });
  await buy(other, { targetTier: "omni" });
  await refund(first.pi);
  expect(await owned(other)).toEqual({ tier: null, packs: [] });
});

test("an unfinished checkout never locks the buyer out", async () => {
  const who = await buyer();
  const first = await (await shop.checkout(who, { targetTier: "pro" })).json();
  // Same selection: the open page is offered again instead of a second one.
  const again = await shop.checkout(who, { targetTier: "pro" });
  expect([again.status, (await again.json()).url]).toEqual([200, first.url]);
  // Different selection: the old page is closed before a new one opens.
  expect((await shop.checkout(who, { targetTier: "omni" })).status).toBe(201);
  expect(sessions.get(first.url.split("/").pop())!.status).toBe("expired");
  const [pending] =
    await db`SELECT session_id FROM checkout_orders WHERE workspace_id=${who.workspace_id} AND state='pending'`;
  expect((await webhook("checkout.session.expired", pending.session_id)).code).toBe("expired");
  expect((await shop.checkout(who, { targetTier: "omni" })).status).toBe(201);
});

const sale = async (body: object, secret = GHL) => {
  const res = await shop.ghl(
    new Request("https://unit.test/v1/webhooks/ghl", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "x-trinity-ghl-secret": secret },
    }),
  );
  return { status: res.status, ...(await res.json()) };
};

test("a GHL sale is licensed only when the processor confirms amount and buyer", async () => {
  const email = `ghl-${uid()}@unit.test`;
  const skus: Sku[] = ["TRI-PRO", "TRI-PACK-QUICKSTART"];
  const paymentId = intent(skus, email);
  const report = { eventId: uid(), email, skus, paymentId };
  expect((await sale(report, "x".repeat(40))).status).toBe(401);
  expect((await sale({ ...report, eventId: uid(), skus: ["TRI-OMNI"] })).code).toBe(
    "payment_unverified",
  );
  expect((await sale({ ...report, eventId: uid(), email: "other@unit.test" })).code).toBe(
    "payment_unverified",
  );
  expect((await sale(report)).code).toBe("applied");
  expect((await sale(report)).code).toBe("duplicate");
  expect(invited).toEqual([]);
  expect(
    await processActivationDelivery(db, async (recipient) => {
      invited.push(recipient);
      return "sent";
    }),
  ).toBe("sent");
  expect(invited).toEqual([email]);
  expect(await processActivationDelivery(db, async () => "sent")).toBe("idle");
  const [w] =
    await db`SELECT w.id AS workspace_id FROM workspaces w JOIN customers c ON c.id=w.customer_id WHERE c.email=${email}`;
  expect(await owned(w)).toEqual({ tier: "pro", packs: ["quickstart"] });

  // A sale that came through our own checkout is left to the payment event.
  const who = await buyer();
  const paid = await buy(who, { targetTier: "essential" });
  const own = { eventId: uid(), email: who.email, skus: ["TRI-ESSENTIAL"], paymentId: paid.pi };
  expect((await sale(own)).code).toBe("handled_by_checkout");

  const { unmatched } = await reconcileSales(db);
  expect(unmatched.some((r: { outcome: string }) => r.outcome === "unverified")).toBe(true);
});

test("GHL activation delivery retries across failures, uses leases and stops on refund", async () => {
  const email = `retry-${uid()}@unit.test`;
  const skus: Sku[] = ["TRI-PRO"];
  const paymentId = intent(skus, email);
  const report = { eventId: uid(), email, skus, paymentId };
  expect((await sale(report)).code).toBe("applied");
  const [order] = await db`SELECT id FROM checkout_orders WHERE payment_id=${paymentId}`;
  expect(await processActivationDelivery(db, async () => "unavailable")).toBe("pending");
  const [pending] =
    await db`SELECT state,attempts FROM activation_deliveries WHERE order_id=${order.id}`;
  expect(pending).toEqual({ state: "pending", attempts: 1 });
  expect(await processActivationDelivery(db, async () => "sent")).toBe("idle");
  await db`UPDATE activation_deliveries SET next_at=now() WHERE order_id=${order.id}`;
  let count = 0;
  const deliver = async (recipient: string) => {
    expect(recipient).toBe(email);
    count++;
    return "sent";
  };
  const outcomes = await Promise.all([
    processActivationDelivery(db, deliver),
    processActivationDelivery(db, deliver),
  ]);
  expect(new Set(outcomes)).toEqual(new Set(["sent", "idle"]));
  expect(count).toBe(1);
  expect((await sale(report)).code).toBe("duplicate");
  expect(await processActivationDelivery(db, deliver)).toBe("idle");

  const refundedEmail = `refund-${uid()}@unit.test`;
  const refundedPayment = intent(skus, refundedEmail);
  expect(
    (await sale({ eventId: uid(), email: refundedEmail, skus, paymentId: refundedPayment })).code,
  ).toBe("applied");
  await db`UPDATE checkout_orders SET state='refunded' WHERE payment_id=${refundedPayment}`;
  expect(await processActivationDelivery(db, deliver)).toBe("cancelled");
  expect(count).toBe(1);
});

test("abandoned delivery lease is recovered and retries are bounded", async () => {
  const email = `lease-${uid()}@unit.test`;
  const skus: Sku[] = ["TRI-ESSENTIAL"];
  const paymentId = intent(skus, email);
  expect((await sale({ eventId: uid(), email, skus, paymentId })).code).toBe("applied");
  const [order] = await db`SELECT id FROM checkout_orders WHERE payment_id=${paymentId}`;
  await db`UPDATE activation_deliveries SET state='sending',attempts=4,
    claim_id=gen_random_uuid(),lease_until=now()-interval '1 second' WHERE order_id=${order.id}`;
  expect(await processActivationDelivery(db, async () => "suppressed")).toBe("failed");
  expect(await processActivationDelivery(db, async () => "sent")).toBe("idle");
  const report = await reconcileSales(db);
  expect(report.delivery.some((r) => r.order_id === order.id && r.state === "failed")).toBe(true);
});
