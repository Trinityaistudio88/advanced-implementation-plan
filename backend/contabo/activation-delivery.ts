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
  const [job] = await db`WITH candidate AS (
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
    WHERE o.id=${job.order_id} AND o.state='paid' AND effective_workspace_tier(w.tier,w.license_expires_at) IS NOT NULL AND NOT w.paused`;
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

/** Recurring activation uses the same bounded mail policy, without inventing a one-time order. */
export async function processRecurringActivation(db: SQL, invite: DeliveryInvite) {
  await db`UPDATE recurring_activation_deliveries SET state='failed',claim_id=NULL,lease_until=NULL
    WHERE state='sending' AND lease_until<=now() AND attempts>=5`;
  const claim = crypto.randomUUID();
  const [job] = await db`WITH candidate AS (
    SELECT subscription_id FROM recurring_activation_deliveries WHERE attempts<5 AND
      ((state='pending' AND next_at<=now()) OR (state='sending' AND lease_until<=now()))
    ORDER BY next_at,subscription_id LIMIT 1 FOR UPDATE SKIP LOCKED
  ) UPDATE recurring_activation_deliveries d SET state='sending',attempts=attempts+1,
    claim_id=${claim},lease_until=now()+interval '2 minutes'
    FROM candidate WHERE d.subscription_id=candidate.subscription_id RETURNING d.subscription_id,d.attempts`;
  if (!job) return "idle";
  const [buyer] = await db`SELECT c.email FROM recurring_licenses r
    JOIN workspaces w ON w.id=r.workspace_id AND w.customer_id=r.customer_id
    JOIN customers c ON c.id=r.customer_id WHERE r.subscription_id=${job.subscription_id}
    AND r.state='active' AND effective_workspace_tier(w.tier,w.license_expires_at) IS NOT NULL AND NOT w.paused`;
  let state = "cancelled";
  if (buyer) {
    const result = await invite(buyer.email).catch(() => "unavailable");
    state = result === "sent" ? "sent" : job.attempts >= 5 ? "failed" : "pending";
  }
  await db`UPDATE recurring_activation_deliveries SET state=${state},claim_id=NULL,lease_until=NULL,
    next_at=now()+interval '30 minutes',delivered_at=CASE WHEN ${state}='sent' THEN now() ELSE NULL END
    WHERE subscription_id=${job.subscription_id} AND claim_id=${claim} AND state='sending'`;
  return state;
}
