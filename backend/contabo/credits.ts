import type { SQL } from "bun";
import { INCLUDED_TOKENS, packTokens } from "../../src/domain/ai-tokens";
import { projectFulfillment } from "../../src/domain/fulfillment";
import type { Tier } from "../../src/domain/types";
import { verifiedOrders } from "./orders";
import type { OperationIdentity } from "./operations";

const milli = (tokens: number) => BigInt(tokens) * 1000n;
const positive = (n: bigint) => (n > 0n ? n : 0n);

/** Whether the TRINITY model is metered. Off for a personal install running its own gateway. */
export const managedAi = (env: Record<string, string | undefined> = Bun.env) =>
  env["TRINITY_MANAGED_AI"] === "true";

/** The purchase journal and the inference journal are the sources of truth; amounts are tokens
 * x 1000. Each run records how much of it the plan covered, so a later plan change never moves
 * past usage between the allowance and bought packs. Call with the workspace lock held. */
export async function creditBalance(tx: SQL, who: OperationIdentity) {
  const [w] = await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,
    EXISTS(SELECT 1 FROM recurring_licenses r WHERE r.workspace_id=w.id) AS subscribed
    FROM workspaces w WHERE w.id=${who.workspace_id} AND w.customer_id=${who.customer_id}`;
  const orders = await verifiedOrders(tx, who);
  const projection = projectFulfillment(who.customer_id, who.workspace_id, orders, !!w?.subscribed);
  const applied = new Set(projection.applied);
  const bought = orders.filter((o) => applied.has(o.id)).flatMap((o) => o.skus.map(packTokens));
  const granted = bought.reduce((sum, tokens) => sum + milli(tokens), 0n);
  const allowance = w?.tier ? milli(INCLUDED_TOKENS[w.tier as Tier]) : 0n;
  // Monthly plans refill each calendar month; a one-time license has its allowance once.
  const [used] = await tx`SELECT
    COALESCE(SUM(LEAST(charged,included)) FILTER (WHERE NOT ${!!w?.subscribed} OR created_at>=date_trunc('month',now())),0)::text AS included,
    COALESCE(SUM(GREATEST(charged-included,0)),0)::text AS extra,
    COALESCE(SUM(charged) FILTER (WHERE status='settled'),0)::text AS spent,
    COALESCE(SUM(charged) FILTER (WHERE status<>'settled'),0)::text AS held
    FROM (SELECT included,status,created_at,
      CASE WHEN status='settled' THEN actual ELSE maximum END AS charged
      FROM inference_runs WHERE mode='managed' AND status<>'released'
      AND workspace_id=${who.workspace_id} AND customer_id=${who.customer_id}) r`;
  const includedLeft = positive(allowance - BigInt(used.included));
  const packLeft = granted - BigInt(used.extra);
  return {
    granted,
    included: allowance,
    includedLeft,
    spent: BigInt(used.spent),
    held: BigInt(used.held),
    available: includedLeft + positive(packLeft),
    shortfall: positive(-packLeft),
    packs: bought.filter((tokens) => tokens > 0).length,
    renews: !!w?.subscribed,
  };
}

export async function readCredits(db: SQL, who: OperationIdentity) {
  return db.begin(async (tx) => {
    const [w] =
      await tx`SELECT id FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
    if (!w) return null;
    await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
    const b = await creditBalance(tx, who);
    return {
      granted: b.granted.toString(),
      included: b.included.toString(),
      includedLeft: b.includedLeft.toString(),
      spent: b.spent.toString(),
      held: b.held.toString(),
      available: b.available.toString(),
      shortfall: b.shortfall.toString(),
      packs: b.packs,
      renews: b.renews,
      unit: "token_milliunits",
    };
  });
}
