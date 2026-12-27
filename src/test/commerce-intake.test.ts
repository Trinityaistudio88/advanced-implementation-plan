// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  createStripeIntake,
  matchCheckout,
  type CheckoutSnapshot,
  type ProcessorCheckout,
} from "../server/stripe-intake.server";
import {
  issueActivation,
  redeemActivation,
  type ActivationRecord,
  type ActivationRepository,
} from "../server/activation.server";
import { projectFulfillment, type VerifiedOrder } from "../domain/fulfillment";

const secret = "unit-fixture-not-a-provider-secret";
const now = 1798390800;
const encode = new TextEncoder();
async function signedRequest(body: string, timestamp = now) {
  const key = await crypto.subtle.importKey(
    "raw",
    encode.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = Array.from(
    new Uint8Array(await crypto.subtle.sign("HMAC", key, encode.encode(timestamp + "." + body))),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  return new Request("https://test.invalid/webhook", {
    method: "POST",
    body,
    headers: { "stripe-signature": "t=" + timestamp + ",v1=" + signature },
  });
}
const event = (
  id: string,
  sessionId: string,
  type = "checkout.session.completed",
  livemode = false,
) => JSON.stringify({ id, type, livemode, data: { object: { id: sessionId } } });
function snapshot(
  id: string,
  seq: number,
  skus: CheckoutSnapshot["skus"],
  customerId = "a",
): CheckoutSnapshot {
  return {
    id,
    customerId,
    workspaceId: "workspace-" + customerId,
    sequence: seq,
    skus,
    checkoutSessionId: "cs_" + id,
    stripeCustomerId: "cus_" + customerId,
    priceIds: Object.fromEntries(skus.map((sku) => [sku, "price_" + sku])),
  };
}
function payment(s: CheckoutSnapshot, amounts: number[]): ProcessorCheckout {
  return {
    id: s.checkoutSessionId,
    customerId: s.stripeCustomerId,
    paymentId: "pi_" + s.id,
    livemode: false,
    status: "paid",
    paymentState: "paid",
    currency: "usd",
    totalMinor: amounts.reduce((a, b) => a + b, 0),
    items: s.skus.map((sku, i) => ({
      priceId: "price_" + sku,
      quantity: 1,
      subtotalMinor: amounts[i] ?? 0,
    })),
  };
}
function fixture() {
  const snapshots = new Map<string, CheckoutSnapshot>();
  const payments = new Map<string, ProcessorCheckout>();
  const events = new Set<string>();
  const orders = new Map<string, VerifiedOrder>();
  let riskCalls = 0;
  const handler = createStripeIntake(
    {
      async findCheckout(id) {
        return snapshots.get(id) ?? null;
      },
      async retrieveCheckout(id) {
        const p = payments.get(id);
        if (!p) throw new Error();
        return p;
      },
      async commit(id, order) {
        if (
          events.has(id) ||
          Array.from(orders.values()).some((o) => o.paymentId === order.paymentId)
        )
          return "duplicate";
        events.add(id);
        orders.set(order.id, order);
        return "applied";
      },
      async reconcileRisk() {
        riskCalls++;
      },
    },
    { enabled: true, secret },
  );
  return {
    handler,
    orders,
    get riskCalls() {
      return riskCalls;
    },
    add(s: CheckoutSnapshot, p: ProcessorCheckout) {
      snapshots.set(s.checkoutSessionId, s);
      payments.set(s.checkoutSessionId, p);
    },
  };
}
describe("signed test-mode intake (fixture processor and storage)", () => {
  it.each([
    {
      skus: [["TRI-ESSENTIAL"], ["TRI-UP-ESS-PRO"], ["TRI-UP-PRO-OMNI"], ["TRI-PACK-QUICKSTART"]],
      amounts: [[1900], [3000], [5000], [900]],
      tier: "omni",
    },
    {
      skus: [["TRI-ESSENTIAL"], ["TRI-UP-ESS-OMNI"], ["TRI-PACK-QUICKSTART"]],
      amounts: [[1900], [8000], [900]],
      tier: "omni",
    },
    {
      skus: [["TRI-PRO"], ["TRI-UP-PRO-OMNI"], ["TRI-PACK-QUICKSTART"]],
      amounts: [[4900], [5000], [900]],
      tier: "omni",
    },
    { skus: [["TRI-OMNI", "TRI-PACK-QUICKSTART"]], amounts: [[9900, 900]], tier: "omni" },
    { skus: [["TRI-ESSENTIAL", "TRI-PACK-QUICKSTART"]], amounts: [[1900, 900]], tier: "essential" },
    { skus: [["TRI-PRO", "TRI-PACK-QUICKSTART"]], amounts: [[4900, 900]], tier: "pro" },
  ])("verifies purchase/upsell combination %#", async ({ skus, amounts, tier }) => {
    const f = fixture();
    for (let i = 0; i < skus.length; i++) {
      const s = snapshot("o" + i, i, skus[i] as CheckoutSnapshot["skus"]);
      f.add(s, payment(s, amounts[i] ?? []));
      const r = await f.handler(await signedRequest(event("evt_" + i, s.checkoutSessionId)), now);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ code: "applied" });
    }
    const projection = projectFulfillment("a", "workspace-a", [...f.orders.values()]);
    expect(projection.tier).toBe(tier);
    expect(projection.packs).toEqual(["quickstart"]);
    expect(projection.review).toEqual([]);
  });
  it("rejects tampering, stale signatures, live events and cross-customer checkout", async () => {
    const f = fixture();
    const s = snapshot("x", 1, ["TRI-ESSENTIAL"]);
    f.add(s, { ...payment(s, [1900]), customerId: "cus_other" });
    expect(
      (await f.handler(await signedRequest(event("evt_x", s.checkoutSessionId)), now)).status,
    ).toBe(409);
    expect(
      (await f.handler(await signedRequest(event("evt_x", s.checkoutSessionId), now - 301), now))
        .status,
    ).toBe(401);
    expect(
      (
        await f.handler(
          await signedRequest(
            event("evt_x", s.checkoutSessionId, "checkout.session.completed", true),
          ),
          now,
        )
      ).status,
    ).toBe(403);
    const valid = await signedRequest(event("evt_x", s.checkoutSessionId));
    const tampered = new Request(valid.url, {
      method: "POST",
      headers: valid.headers,
      body: event("evt_y", s.checkoutSessionId),
    });
    expect((await f.handler(tampered, now)).status).toBe(401);
    expect(f.orders.size).toBe(0);
  });
  it("never grants unpaid checkout, rejects mismatched price, and handles duplicate event/payment", async () => {
    const f = fixture();
    const s = snapshot("x", 1, ["TRI-ESSENTIAL"]);
    f.add(s, { ...payment(s, [1900]), status: "unpaid" });
    expect(
      await (await f.handler(await signedRequest(event("evt_1", s.checkoutSessionId)), now)).json(),
    ).toEqual({ code: "awaiting_payment" });
    expect(f.orders.size).toBe(0);
    expect(
      matchCheckout(s, {
        ...payment(s, [1900]),
        items: [{ priceId: "wrong", quantity: 1, subtotalMinor: 1900 }],
      }),
    ).toBeNull();
    f.add(s, payment(s, [1900]));
    for (const id of ["evt_2", "evt_2", "evt_3"])
      await f.handler(
        await signedRequest(
          event(id, s.checkoutSessionId, "checkout.session.async_payment_succeeded"),
        ),
        now,
      );
    expect(f.orders.size).toBe(1);
  });
  it("routes risk events to reconciliation and refuses disabled configuration", async () => {
    const f = fixture();
    expect(
      (await f.handler(await signedRequest(event("evt_r", "ch_x", "charge.refunded")), now)).status,
    ).toBe(200);
    expect(f.riskCalls).toBe(1);
    const disabled = createStripeIntake({} as Parameters<typeof createStripeIntake>[0], {
      enabled: false,
      secret: "",
    });
    expect((await disabled(await signedRequest(event("evt_x", "cs_x")), now)).status).toBe(503);
  });
});

describe("opaque activation (atomic fixture repository)", () => {
  it("stores hash only, binds verified customer/workspace, expires, and consumes once", async () => {
    const records = new Map<string, ActivationRecord>();
    const used = new Set<string>();
    const repo: ActivationRepository = {
      async insert(record) {
        records.set(record.tokenHash, record);
      },
      async consume(input) {
        const r = records.get(input.tokenHash);
        if (
          !r ||
          used.has(input.tokenHash) ||
          r.expiresAt <= input.now ||
          r.customerId !== input.customerId ||
          r.workspaceId !== input.workspaceId
        )
          return false;
        used.add(input.tokenHash);
        return true;
      },
    };
    const time = now * 1000;
    const invite = await issueActivation(repo, "a", "workspace-a", time);
    expect(invite.token).toMatch(/^[a-f0-9]{64}$/);
    expect(records.has(invite.token)).toBe(false);
    const a = {
      customerId: "a",
      workspaceId: "workspace-a",
      emailVerified: true,
      sessionActive: true,
    };
    expect(await redeemActivation(repo, { ...a, customerId: "b" }, invite.token, time)).toBe(false);
    expect(
      await redeemActivation(repo, { ...a, workspaceId: "workspace-b" }, invite.token, time),
    ).toBe(false);
    expect(await redeemActivation(repo, { ...a, emailVerified: false }, invite.token, time)).toBe(
      false,
    );
    const concurrent = await Promise.all([
      redeemActivation(repo, a, invite.token, time),
      redeemActivation(repo, a, invite.token, time),
    ]);
    expect(concurrent.filter(Boolean)).toHaveLength(1);
    const expired = await issueActivation(repo, "a", "workspace-a", time);
    expect(await redeemActivation(repo, a, expired.token, expired.expiresAt)).toBe(false);
  });
});
