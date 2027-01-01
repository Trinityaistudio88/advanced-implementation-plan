import type { SQL } from "bun";

export type DeliveryInvite = (email: string) => Promise<string>;

/** A processor-verified, applied GHL order enqueues once in its license transaction.
 * A leased attempt survives process loss; only an accepted delivery response is "sent".
 * Ambiguous transport outcomes can cause a duplicate email, never another license or charge.
 */
export async function processActivationDelivery(db: SQL, invite: DeliveryInvite) {
  await db`UPDATE activation_deliveries SET state='failed',claim_id=NULL,lease_until=NULL
    WHERE state='sending' AND lease_until<=now() AND attempts>=5`;
  const claim = crypto.randomUUID();
  const [job] =
    await db`WITH candidate AS (
    SELECT order_id FROM activation_deliveries WHERE attempts<5 AND
      ((state='pending' AND next_at<=now()) OR (state='sending' AND lease_until<=now()))
    ORDER BY next_at,order_id LIMIT 1 FOR UPDATE SKIP LOCKED
  ) UPDATE activation_deliveries d SET state='sending',attempts=attempts+1,
    claim_id=${claim},lease_until=now()+interval '2 minutes'
    FROM candidate WHERE d.order_id=candidate.order_id RETURNING d.order_id,d.attempts`;
  if (!job) return "idle";
  const [buyer] = await db`SELECT c.email FROM checkout_orders o
    JOIN workspaces w ON w.id=o.workspace_id AND w.customer_id=o.customer_id
    JOIN customers c ON c.id=o.customer_id
    WHERE o.id=${job.order_id} AND o.state='paid' AND w.tier IS NOT NULL AND NOT w.paused`;
  let state = "cancelled";
  if (buyer) {
    const result = await invite(buyer.email).catch(() => "unavailable");
    state = result === "sent" ? "sent" : job.attempts >= 5 ? "failed" : "pending";
  }
  await db`UPDATE activation_deliveries SET state=${state},claim_id=NULL,lease_until=NULL,
    next_at=now()+interval '30 minutes',delivered_at=CASE WHEN ${state}='sent' THEN now() ELSE NULL END
    WHERE order_id=${job.order_id} AND claim_id=${claim} AND state='sending'`;
  return state;
}
