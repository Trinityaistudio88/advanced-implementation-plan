import { describe, expect, it } from "vitest";
import { buildOrder } from "../domain/pricing";
import { projectFulfillment, type VerifiedOrder } from "../domain/fulfillment";
import { matchCheckout } from "../server/stripe-intake.server";

describe("credit pack commercial contract", () => {
  it("quotes the repeatable credit pack only for a licensed workspace", () => {
    const request = {
      targetTier: null,
      packs: [],
      ownedPacks: [],
      creditPack: true,
    } as const;
    expect(buildOrder({ ...request, currentTier: null }).ok).toBe(false);
    const quote = buildOrder({ ...request, currentTier: "essential" });
    expect(quote.ok && quote.value.total.amount).toBe(6900);
    expect(quote.ok && quote.value.items.map((i) => i.sku)).toEqual(["TRI-CREDIT-69"]);
  });
  it("accepts only the exact mapped test price and never a live checkout", () => {
    const snapshot = {
      id: "credit",
      customerId: "customer",
      workspaceId: "workspace",
      sequence: 2,
      checkoutSessionId: "cs_test",
      stripeCustomerId: "cus_test",
      skus: ["TRI-CREDIT-69"],
      priceIds: { "TRI-CREDIT-69": "price_credit" },
    } as const;
    const payment = {
      id: "cs_test",
      customerId: "cus_test",
      paymentId: "pi_test",
      livemode: false,
      status: "paid",
      paymentState: "paid",
      currency: "USD",
      totalMinor: 6900,
      items: [{ priceId: "price_credit", quantity: 1, subtotalMinor: 6900 }],
    } as const;
    const order = matchCheckout(snapshot, payment);
    expect(order?.skus).toEqual(["TRI-CREDIT-69"]);
    expect(matchCheckout(snapshot, { ...payment, livemode: true })).toBeNull();
    expect(matchCheckout(snapshot, { ...payment, totalMinor: 1 })).toBeNull();
    expect(
      matchCheckout(snapshot, {
        ...payment,
        items: [{ priceId: "price_wrong", quantity: 1, subtotalMinor: 6900 }],
      }),
    ).toBeNull();
  });
  it("preserves repeat purchases and revokes refunded or orphaned credit orders", () => {
    const base: VerifiedOrder = {
      id: "base",
      customerId: "customer",
      workspaceId: "workspace",
      paymentId: "base_pay",
      sequence: 1,
      skus: ["TRI-ESSENTIAL"],
      paidMinor: 1900,
      currency: "USD",
      state: "paid",
    };
    const credit: VerifiedOrder = {
      ...base,
      id: "credit1",
      paymentId: "pay1",
      sequence: 2,
      skus: ["TRI-CREDIT-69"],
      paidMinor: 6900,
    };
    const next: VerifiedOrder = { ...credit, id: "credit2", paymentId: "pay2", sequence: 3 };
    expect(projectFulfillment("customer", "workspace", [base, credit, next]).applied).toEqual([
      "base",
      "credit1",
      "credit2",
    ]);
    expect(
      projectFulfillment("customer", "workspace", [
        base,
        credit,
        { ...next, state: "refunded" },
      ]).applied,
    ).toEqual(["base", "credit1"]);
    expect(projectFulfillment("customer", "workspace", [credit, next]).applied).toEqual([]);
  });
});
