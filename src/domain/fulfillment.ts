import { productBySku, type PackId, type Sku } from "./pricing";
import type { Tier } from "./types";

/** Canonical, server-owned order snapshot. Never deserialize a client request as this type. */
export interface VerifiedOrder {
  id: string;
  customerId: string;
  workspaceId: string;
  paymentId: string;
  /** Immutable sequence assigned by the transactional checkout service, not webhook arrival. */
  sequence: number;
  skus: readonly Sku[];
  paidMinor: number;
  currency: string;
  state: "paid" | "refunded" | "disputed" | "partial_refund";
}

export interface FulfillmentProjection {
  tier: Tier | null;
  packs: PackId[];
  applied: string[];
  review: { orderId: string; reason: string }[];
}

/**
 * Rebuilds grants from durable, verified order snapshots. A refunded base invalidates dependent
 * upgrades; a dispute or partial refund blocks the affected order pending reconciliation.
 * The persistence layer must enforce globally unique payment IDs and atomic replacement.
 */
export function projectFulfillment(
  customerId: string,
  workspaceId: string,
  orders: readonly VerifiedOrder[],
  /** The plan comes from a monthly subscription, so token packs need no one-time license. */
  subscribed = false,
): FulfillmentProjection {
  const result: FulfillmentProjection = { tier: null, packs: [], applied: [], review: [] };
  const ids = new Map<string, number>();
  const payments = new Map<string, number>();
  for (const order of orders) {
    ids.set(order.id, (ids.get(order.id) ?? 0) + 1);
    payments.set(order.paymentId, (payments.get(order.paymentId) ?? 0) + 1);
  }
  const review = (order: VerifiedOrder, reason: string) =>
    result.review.push({ orderId: order.id, reason });
  for (const order of [...orders].sort(
    (a, b) => a.sequence - b.sequence || a.id.localeCompare(b.id),
  )) {
    if (order.customerId !== customerId || order.workspaceId !== workspaceId) {
      review(order, "scope_mismatch");
      continue;
    }
    if (
      !order.id ||
      !order.paymentId ||
      ids.get(order.id) !== 1 ||
      payments.get(order.paymentId) !== 1
    ) {
      review(order, "duplicate_or_missing_identity");
      continue;
    }
    if (!Number.isSafeInteger(order.sequence) || order.sequence < 0) {
      review(order, "invalid_sequence");
      continue;
    }
    if (order.state === "refunded") continue;
    if (order.state !== "paid") {
      review(order, "payment_under_review");
      continue;
    }
    const products = order.skus.map(productBySku);
    if (
      !products.length ||
      new Set(order.skus).size !== order.skus.length ||
      products.some((p) => !p)
    ) {
      review(order, "invalid_catalog_items");
      continue;
    }
    const total = products.reduce((sum, p) => sum + (p?.price.amount ?? 0), 0);
    if (
      order.currency !== "USD" ||
      !Number.isSafeInteger(order.paidMinor) ||
      order.paidMinor !== total
    ) {
      review(order, "amount_or_currency_mismatch");
      continue;
    }
    const tierProducts = products.filter((p) => p?.kind === "tier" || p?.kind === "upgrade");
    if (tierProducts.length > 1) {
      review(order, "multiple_tier_items");
      continue;
    }
    const plan = tierProducts[0];
    let candidate = result.tier;
    if (plan) {
      if (
        !plan.tier ||
        (plan.kind === "tier" && candidate !== null) ||
        (plan.kind === "upgrade" && plan.from !== candidate)
      ) {
        review(order, "ineligible_tier_transition");
        continue;
      }
      candidate = plan.tier;
    }
    const packs = products.flatMap((p) => (p?.pack ? [p.pack] : []));
    const tokensOnly = products.every((p) => p?.kind === "credit");
    if (
      (!candidate && !(subscribed && tokensOnly)) ||
      packs.some((p) => result.packs.includes(p))
    ) {
      review(order, "ineligible_enhancement_or_missing_license");
      continue;
    }
    result.tier = candidate;
    result.packs.push(...packs);
    result.applied.push(order.id);
  }
  return result;
}
