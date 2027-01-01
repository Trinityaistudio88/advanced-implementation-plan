import type { SQL } from "bun";
import { TIER_PRICE, TIER_ORDER } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import { sameSecret } from "./request-guard";

type Prices = Record<Tier, string>;
// Read-only processor port. This bridge never creates a price, subscription, invoice or charge.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Processor = (path: string) => Promise<any>;
const id = (value: unknown, prefix: string): value is string =>
  typeof value === "string" && new RegExp("^" + prefix + "_[A-Za-z0-9_]{1,200}$").test(value);
const emailAddress = (value: unknown) =>
  typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    ? value.toLowerCase()
    : null;
const json = (code: string, status = 200) =>
  Response.json({ code }, { status, headers: { "cache-control": "no-store" } });

export function recurringPrices(raw: string | undefined): Prices | null {
  try {
    const parsed = JSON.parse(raw ?? "");
    if (!parsed || !TIER_ORDER.every((tier) => id(parsed[tier], "price"))) return null;
    if (new Set(TIER_ORDER.map((tier) => parsed[tier])).size !== TIER_ORDER.length) return null;
    return parsed as Prices;
  } catch {
    return null;
  }
}

/** Only an actual paid, non-prorated, single monthly USD invoice grants a tier.
 * Unsupported processor shapes, trials, credits, discounts, mixed plans and unpaid periods
 * fail closed rather than attempting to reconstruct a paid entitlement.
 */
async function verifyPeriod(stripe: Processor, subscriptionId: string, prices: Prices) {
  const sub = await stripe("subscriptions/" + subscriptionId);
  if (sub?.id !== subscriptionId || sub.livemode !== false || !id(sub.customer, "cus"))
    throw new Error("subscription_identity");
  const customer = await stripe("customers/" + sub.customer);
  const email = emailAddress(customer?.email);
  if (customer?.id !== sub.customer || customer.livemode !== false || !email)
    throw new Error("customer_identity");
  const base = { email, stripeCustomerId: sub.customer as string };
  const inactive = { ...base, tier: null, paidUntil: null, invoiceId: null, paymentId: null };
  if (
    sub.status !== "active" ||
    sub.pause_collection ||
    sub.items?.has_more !== false ||
    sub.items.data?.length !== 1 ||
    !id(sub.latest_invoice, "in")
  )
    return inactive;
  const item = sub.items.data[0];
  const price = item?.price;
  const tier = TIER_ORDER.find((t) => prices[t] === price?.id);
  const start = item?.current_period_start,
    end = item?.current_period_end,
    now = Math.floor(Date.now() / 1000);
  if (
    !tier ||
    !id(item.id, "si") ||
    item.quantity !== 1 ||
    price.livemode !== false ||
    price.currency !== "usd" ||
    price.unit_amount !== TIER_PRICE[tier] * 100 ||
    price.recurring?.interval !== "month" ||
    price.recurring?.interval_count !== 1 ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start > now ||
    end <= now ||
    end - start < 27 * 86400 ||
    end - start > 32 * 86400
  )
    return inactive;
  const amount = TIER_PRICE[tier] * 100;
  const invoice = await stripe("invoices/" + sub.latest_invoice);
  const line = invoice?.lines?.data?.[0];
  if (
    invoice?.id !== sub.latest_invoice ||
    invoice.livemode !== false ||
    invoice.customer !== sub.customer ||
    invoice.parent?.subscription_details?.subscription !== subscriptionId ||
    invoice.status !== "paid" ||
    invoice.currency !== "usd" ||
    invoice.amount_paid !== amount ||
    invoice.amount_remaining !== 0 ||
    invoice.lines?.has_more !== false ||
    invoice.lines.data?.length !== 1 ||
    line?.pricing?.price_details?.price !== price.id ||
    line?.parent?.subscription_item_details?.subscription_item !== item.id ||
    line.parent.subscription_item_details.proration !== false ||
    line.amount !== amount ||
    line.period?.start !== start ||
    line.period?.end !== end
  )
    return inactive;
  const payments = await stripe("invoice_payments?invoice=" + sub.latest_invoice + "&limit=2");
  const payment = payments?.data?.[0];
  if (
    payments?.has_more !== false ||
    payments.data?.length !== 1 ||
    payment?.livemode !== false ||
    payment.status !== "paid" ||
    payment.invoice !== invoice.id ||
    payment.currency !== "usd" ||
    payment.amount_paid !== amount ||
    payment.payment?.type !== "payment_intent" ||
    !id(payment.payment.payment_intent, "pi")
  )
    return inactive;
  const paymentId = payment.payment.payment_intent as string;
  const pi = await stripe("payment_intents/" + paymentId + "?expand[]=latest_charge");
  const charge = pi?.latest_charge;
  if (
    pi?.id !== paymentId ||
    pi.livemode !== false ||
    pi.status !== "succeeded" ||
    pi.customer !== sub.customer ||
    pi.currency !== "usd" ||
    pi.amount_received !== amount ||
    charge?.livemode !== false ||
    charge.paid !== true ||
    charge.refunded !== false ||
    charge.disputed !== false ||
    charge.amount_refunded !== 0
  )
    return inactive;
  const until = Math.min(end, Number.isSafeInteger(sub.cancel_at) ? sub.cancel_at : end);
  if (until <= now) return inactive;
  return {
    ...base,
    tier,
    paidUntil: new Date(until * 1000),
    invoiceId: invoice.id as string,
    paymentId,
  };
}

export function recurringLicensing(config: {
  db: SQL;
  stripe: Processor;
  prices: Prices | null;
  enabled: boolean;
  ghlSecret: string;
}) {
  const { db, stripe, prices } = config;
  const enabled = config.enabled && !!prices && config.ghlSecret.length >= 32;

  async function sync(subscriptionId: string, reportedEmail?: string) {
    if (!enabled || !prices || !id(subscriptionId, "sub")) return "not_commissioned";
    return db.begin(async (tx) => {
      // Serialize all observations for this subscription; no stale event can overwrite newer facts.
      await tx`SELECT pg_advisory_xact_lock(hashtext(${"subscription:" + subscriptionId}))`;
      const [known] =
        await tx`SELECT r.*,c.email FROM recurring_licenses r JOIN customers c ON c.id=r.customer_id
        WHERE r.subscription_id=${subscriptionId}`;
      if (!known && !reportedEmail) return "unknown_subscription";
      const observed = await verifyPeriod(stripe, subscriptionId, prices);
      if (reportedEmail && reportedEmail !== observed.email) return "buyer_mismatch";
      if (
        known &&
        (known.email !== observed.email || known.stripe_customer_id !== observed.stripeCustomerId)
      )
        return "buyer_mismatch";
      if (!known && !observed.tier) return "payment_unverified";
      const [customer] = await tx`INSERT INTO customers(email) VALUES(${observed.email})
        ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id`;
      await tx`INSERT INTO workspaces(customer_id) VALUES(${customer.id}) ON CONFLICT(customer_id) DO NOTHING`;
      const [w] =
        await tx`SELECT id,tier,license_expires_at FROM workspaces WHERE customer_id=${customer.id} FOR UPDATE`;
      if (!known) {
        const [prior] =
          await tx`SELECT subscription_id FROM recurring_licenses WHERE workspace_id=${w.id}`;
        const [legacy] =
          await tx`SELECT id FROM checkout_orders WHERE workspace_id=${w.id} LIMIT 1`;
        if (prior || legacy || w.tier || w.license_expires_at) return "manual_review";
      }
      // The shorter verification lease protects against missed cancellations or payment events.
      const expiry = observed.paidUntil
        ? new Date(Math.min(+observed.paidUntil, Date.now() + 30 * 60_000)).toISOString()
        : new Date(0).toISOString();
      const state = observed.tier ? "active" : "inactive";
      await tx`INSERT INTO recurring_licenses(subscription_id,customer_id,workspace_id,stripe_customer_id,
        invoice_id,payment_id,state,next_check_at) VALUES(${subscriptionId},${customer.id},${w.id},
        ${observed.stripeCustomerId},${observed.invoiceId},${observed.paymentId},${state},now()+interval '5 minutes')
        ON CONFLICT(subscription_id) DO UPDATE SET invoice_id=excluded.invoice_id,payment_id=excluded.payment_id,
        state=excluded.state,next_check_at=excluded.next_check_at,verified_at=now()`;
      await tx`UPDATE workspaces SET tier=${observed.tier},license_expires_at=${expiry} WHERE id=${w.id}`;
      if (!known && observed.tier)
        await tx`INSERT INTO recurring_activation_deliveries(subscription_id) VALUES(${subscriptionId})`;
      if (!known || known.state !== state)
        await tx`INSERT INTO audit_events(customer_id,workspace_id,kind) VALUES(${customer.id},${w.id},${"subscription_" + state})`;
      return state;
    });
  }

  async function report(req: Request) {
    if (!enabled) return json("not_commissioned", 503);
    if (req.method !== "POST") return json("method_not_allowed", 405);
    if (!sameSecret(req.headers.get("x-trinity-ghl-secret") ?? "", config.ghlSecret))
      return json("invalid_signature", 401);
    const raw = await req.text();
    if (raw.length > 16000) return json("body_too_large", 413);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json("invalid_report", 400);
    }
    const email = emailAddress(body?.email);
    if (!email || !id(body?.subscriptionId, "sub")) return json("invalid_report", 400);
    const result = await sync(body.subscriptionId, email);
    return json(result, result === "active" || result === "inactive" ? 200 : 409);
  }

  async function refreshDue() {
    if (!enabled) return;
    const due = await db`SELECT subscription_id FROM recurring_licenses WHERE next_check_at<=now()
      ORDER BY next_check_at LIMIT 8`;
    for (const row of due) {
      try {
        const result = await sync(row.subscription_id);
        if (result === "active" || result === "inactive") continue;
      } catch {
        // Keep the existing lease until it expires, never extend it on transport failure.
      }
      await db`UPDATE recurring_licenses SET next_check_at=now()+interval '1 minute'
        WHERE subscription_id=${row.subscription_id} AND next_check_at<=now()`;
    }
  }

  return { enabled, report, sync, refreshDue };
}
