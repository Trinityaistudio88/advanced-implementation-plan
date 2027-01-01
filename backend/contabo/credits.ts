import type { SQL } from "bun";
import { projectFulfillment } from "../../src/domain/fulfillment";
import { CREDIT_PACK } from "../../src/domain/intelligence-router";
import { verifiedOrders } from "./orders";
import type { OperationIdentity } from "./operations";

export const PACK_MILLIUNITS = BigInt(CREDIT_PACK.referenceUnits) * 1000n;

/** The durable purchase journal and inference journal are the sources of truth.
 * Call with authenticated tenant context and workspace lock already held.
 * Credit revocation never erases historical spending. */
export async function creditBalance(tx: SQL, who: OperationIdentity) {
  const orders = await verifiedOrders(tx, who);
  const projection = projectFulfillment(who.customer_id, who.workspace_id, orders);
  const applied = new Set(projection.applied);
  const packs = orders.filter((o) => applied.has(o.id) && o.skus.includes("TRI-CREDIT-69")).length;
  const granted = BigInt(packs) * PACK_MILLIUNITS;
  const [totals] = await tx`SELECT
    COALESCE(SUM(actual) FILTER (WHERE status='settled'),0)::text AS spent,
    COALESCE(SUM(maximum) FILTER (WHERE status IN ('reserved','review')),0)::text AS held
    FROM inference_runs WHERE mode='managed' AND workspace_id=${who.workspace_id} AND customer_id=${who.customer_id}`;
  const spent = BigInt(totals.spent);
  const held = BigInt(totals.held);
  const remaining = granted - spent - held;
  return {
    granted,
    spent,
    held,
    available: remaining > 0n ? remaining : 0n,
    shortfall: remaining < 0n ? -remaining : 0n,
    packs,
  };
}

export async function readCredits(db: SQL, who: OperationIdentity) {
  return db.begin(async (tx) => {
    const [w] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
    if (!w) return null;
    await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
    const balance = await creditBalance(tx, who);
    return {
      granted: balance.granted.toString(),
      spent: balance.spent.toString(),
      held: balance.held.toString(),
      available: balance.available.toString(),
      shortfall: balance.shortfall.toString(),
      packs: balance.packs,
      unit: "reference_milliunits",
      sandbox: true,
    };
  });
}
