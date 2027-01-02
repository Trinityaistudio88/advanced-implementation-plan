import type { SQL } from "bun";
import { projectFulfillment } from "../../src/domain/fulfillment";
import { buildOrder, productBySku, type PackId, type Sku } from "../../src/domain/pricing";
import type { Tier } from "../../src/domain/types";
import { hashActivationToken } from "../../src/server/activation.server";
import {
  createStripeIntake,
  type CheckoutSnapshot,
  type ProcessorCheckout,
} from "../../src/server/stripe-intake.server";
import { decodePacks, decodeSkus, verifiedOrders } from "./orders";

/** One-time sales: checkout, payment events, refunds and GHL-originated sales. */
export interface CommerceConfig {
  db: SQL;
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  stripe: (path: string, form?: URLSearchParams, idempotency?: string) => Promise<any>;
  enabled: boolean;
  webhookSecret: string;
  priceIds: Record<string, string>;
  appUrl: string;
  creditPacks: boolean;
  ghlSecret: string;
  /** True only when the operator switched live sales on with live credentials. */
  livemode?: boolean;
}

export interface Buyer {
  customer_id: string;
  workspace_id: string;
  email: string;
}

/** How long a checkout that never reached the processor blocks a new one. */
const ABANDONED_MS = 5 * 60_000;
const TIERS = ["essential", "pro", "omni"];
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

export function commerce(config: CommerceConfig) {
  const { db, stripe, priceIds, appUrl } = config;
  const live = config.livemode ?? false;

  async function reproject(tx: SQL, customerId: string, workspaceId: string) {
    const orders = await verifiedOrders(tx, {
      customer_id: customerId,
      workspace_id: workspaceId,
    });
    const [r] =
      await tx`SELECT EXISTS(SELECT 1 FROM recurring_licenses WHERE workspace_id=${workspaceId}) AS subscribed`;
    const projection = projectFulfillment(customerId, workspaceId, orders, r.subscribed);
    await tx`UPDATE workspaces SET tier=${projection.tier},packs=${JSON.stringify(projection.packs)}::text::jsonb WHERE id=${workspaceId} AND customer_id=${customerId} AND license_expires_at IS NULL`;
    return projection;
  }

  async function processorState(paymentId: string) {
    const pi = await stripe(
      "payment_intents/" + encodeURIComponent(paymentId) + "?expand[]=latest_charge",
    );
    const charge = pi.latest_charge;
    if (pi.livemode !== live || !charge || typeof charge !== "object")
      throw new Error("payment_unverified");
    if (charge.disputed) return "disputed" as const;
    if (charge.refunded) return "refunded" as const;
    if (charge.amount_refunded > 0) return "partial_refund" as const;
    return "paid" as const;
  }

  const expire = (orderId: string) =>
    db`UPDATE checkout_orders SET state='expired' WHERE id=${orderId} AND state='pending'`;

  const intake = createStripeIntake(
    {
      async findCheckout(sessionId): Promise<CheckoutSnapshot | null> {
        const [r] =
          await db`SELECT *,skus::text AS skus_json,price_ids::text AS price_ids_json FROM checkout_orders WHERE session_id=${sessionId}`;
        return r
          ? {
              id: r.id,
              customerId: r.customer_id,
              workspaceId: r.workspace_id,
              sequence: Number(r.sequence),
              checkoutSessionId: r.session_id,
              stripeCustomerId: r.stripe_customer_id,
              skus: decodeSkus(r.skus_json),
              priceIds: JSON.parse(r.price_ids_json),
            }
          : null;
      },
      async retrieveCheckout(id): Promise<ProcessorCheckout> {
        const s = await stripe("checkout/sessions/" + encodeURIComponent(id));
        const lines = await stripe(
          "checkout/sessions/" + encodeURIComponent(id) + "/line_items?limit=100",
        );
        if (lines.has_more) throw new Error("pagination_required");
        return {
          id: s.id,
          customerId: s.customer,
          paymentId: s.payment_intent ?? "",
          livemode: s.livemode,
          status: s.payment_status === "paid" ? "paid" : "unpaid",
          paymentState:
            s.payment_status === "paid" ? await processorState(s.payment_intent) : "paid",
          currency: s.currency,
          totalMinor: s.amount_total,
          items: lines.data.map(
            (l: { price: { id: string }; quantity: number; amount_subtotal: number }) => ({
              priceId: l.price.id,
              quantity: l.quantity,
              subtotalMinor: l.amount_subtotal,
            }),
          ),
        };
      },
      async commit(eventId, order) {
        return await db.begin(async (tx) => {
          await tx`SELECT id FROM workspaces WHERE id=${order.workspaceId} AND customer_id=${order.customerId} FOR UPDATE`;
          const [evt] =
            await tx`INSERT INTO payment_events(id) VALUES(${eventId}) ON CONFLICT DO NOTHING RETURNING id`;
          if (!evt) return "duplicate";
          const [current] =
            await tx`SELECT state,payment_id FROM checkout_orders WHERE id=${order.id} AND customer_id=${order.customerId} AND workspace_id=${order.workspaceId} FOR UPDATE`;
          if (!current) throw new Error("order_missing");
          if (current.payment_id && current.payment_id !== order.paymentId)
            throw new Error("payment_identity_conflict");
          // A payment that lands after we gave up on the session is still a payment.
          if (current.state !== "pending" && current.state !== "expired") return "duplicate";
          await tx`UPDATE checkout_orders SET state=${order.state},payment_id=${order.paymentId},paid_minor=${order.paidMinor} WHERE id=${order.id}`;
          const projection = await reproject(tx, order.customerId, order.workspaceId);
          const held = projection.review.some((r) => r.orderId === order.id);
          // The buyer is mailed only for a paid order that actually opened a plan.
          if (order.state === "paid" && projection.tier && !held)
            await tx`INSERT INTO activation_deliveries(order_id) VALUES(${order.id}) ON CONFLICT DO NOTHING`;
          await tx`INSERT INTO audit_events(customer_id,workspace_id,kind) VALUES(${order.customerId},${order.workspaceId},'payment_reprojected')`;
          return held ? "review" : "applied";
        });
      },
      async expireCheckout(sessionId) {
        await db`UPDATE checkout_orders SET state='expired' WHERE session_id=${sessionId} AND state='pending'`;
      },
      async reconcileRisk(evt) {
        const category = evt.type.startsWith("charge.dispute")
          ? "disputes"
          : evt.type.startsWith("refund")
            ? "refunds"
            : "charges";
        const obj = await stripe(category + "/" + encodeURIComponent(evt.objectId));
        const chargeId = category === "charges" ? obj.id : obj.charge;
        const charge =
          category === "charges" ? obj : await stripe("charges/" + encodeURIComponent(chargeId));
        if (charge.livemode !== live || typeof charge.payment_intent !== "string")
          throw new Error("risk_unverified");
        // Lock the workspace before fetching the authoritative current processor state.
        await db.begin(async (tx) => {
          const [r] =
            await tx`SELECT * FROM checkout_orders WHERE payment_id=${charge.payment_intent}`;
          if (!r) throw new Error("order_not_yet_received");
          await tx`SELECT id FROM workspaces WHERE id=${r.workspace_id} FOR UPDATE`;
          const [event] =
            await tx`INSERT INTO payment_events(id) VALUES(${evt.id}) ON CONFLICT DO NOTHING RETURNING id`;
          if (!event) return;
          const state = await processorState(charge.payment_intent);
          // Do not automatically restore access after a risk event; require a reconciled review.
          if (state === "paid") return;
          await tx`UPDATE checkout_orders SET state=${state} WHERE id=${r.id}`;
          await reproject(tx, r.customer_id, r.workspace_id);
        });
      },
    },
    { enabled: config.enabled, secret: config.webhookSecret, livemode: live },
  );

  /** An unfinished checkout must never lock a buyer out: resume it, or retire it. */
  async function settlePending(workspaceId: string, skus: Sku[]) {
    const [pending] = await db`SELECT id,session_id,created_at,skus::text AS skus_json
      FROM checkout_orders WHERE workspace_id=${workspaceId} AND state='pending'`;
    if (!pending) return null;
    if (!pending.session_id) {
      if (Date.now() - new Date(pending.created_at).getTime() < ABANDONED_MS)
        return json("checkout_unavailable_or_pending", 409);
      await expire(pending.id);
      return null;
    }
    const path = "checkout/sessions/" + encodeURIComponent(pending.session_id);
    const session = await stripe(path);
    if (session.status === "complete") return json("payment_processing", 409);
    if (session.status === "open") {
      const same = [...decodeSkus(pending.skus_json)].sort().join() === [...skus].sort().join();
      if (same && session.url)
        return json(live ? "checkout_resumed" : "test_checkout_resumed", 200, { url: session.url });
      // A different selection: close the old page first so both can never be paid.
      await stripe(path + "/expire", new URLSearchParams());
    }
    await expire(pending.id);
    return null;
  }

  async function checkout(
    who: Buyer,
    body: unknown,
    pages = { success: "/license", cancel: "/plans" },
  ): Promise<Response> {
    if (!config.enabled) return json("stripe_test_not_configured", 503);
    const input = (body ?? {}) as Record<string, unknown>;
    const { targetTier = null, packs = [], creditPack = false } = input;
    if (
      (targetTier !== null && !TIERS.includes(targetTier as string)) ||
      typeof creditPack !== "boolean" ||
      !Array.isArray(packs) ||
      packs.some((p) => p !== "quickstart")
    )
      return json("invalid_order", 400);
    if (creditPack && !config.creditPacks) return json("credit_pack_not_commissioned", 503);
    const quoteFor = async (tx: SQL) => {
      const [w] =
        await tx`SELECT *,packs::text AS packs_json FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
      if (!w || w.license_expires_at !== null) return null;
      const quote = buildOrder({
        currentTier: w.tier as Tier | null,
        targetTier: targetTier as Tier | null,
        packs: packs as PackId[],
        ownedPacks: decodePacks(w.packs_json),
        creditPack,
      });
      if (!quote.ok || (!w.tier && !targetTier) || w.paused) return null;
      const skus = quote.value.items.map((i) => i.sku);
      return skus.some((s) => !/^price_/.test(priceIds[s] ?? "")) ? null : skus;
    };
    const wanted = await db.begin(quoteFor);
    if (!wanted) return json("checkout_unavailable_or_pending", 409);
    const blocked = await settlePending(who.workspace_id, wanted);
    if (blocked) return blocked;
    const snapshot = await db.begin(async (tx) => {
      const skus = await quoteFor(tx);
      if (!skus) return null;
      const [order] = await tx`INSERT INTO checkout_orders(customer_id,workspace_id,skus,price_ids)
        VALUES(${who.customer_id},${who.workspace_id},${JSON.stringify(skus)}::text::jsonb,${JSON.stringify(priceIds)}::text::jsonb)
        ON CONFLICT(workspace_id) WHERE state='pending' DO NOTHING RETURNING *,skus::text AS skus_json`;
      return order ?? null;
    });
    if (!snapshot) return json("checkout_unavailable_or_pending", 409);
    const customer = await stripe(
      "customers",
      new URLSearchParams({ email: who.email }),
      "trinity-one-customer-" + who.customer_id,
    );
    const form = new URLSearchParams({
      mode: "payment",
      customer: customer.id,
      success_url: appUrl + pages.success,
      cancel_url: appUrl + pages.cancel,
      integration_identifier: "trinity-one-" + snapshot.id.replaceAll("-", "").slice(0, 8),
    });
    decodeSkus(snapshot.skus_json).forEach((sku: Sku, index: number) => {
      form.set("line_items[" + index + "][price]", priceIds[sku]!);
      form.set("line_items[" + index + "][quantity]", "1");
    });
    const session = await stripe("checkout/sessions", form, "trinity-one-checkout-" + snapshot.id);
    if (session.livemode !== live || !session.url) throw new Error("checkout_unverified");
    await db`UPDATE checkout_orders SET session_id=${session.id},stripe_customer_id=${customer.id} WHERE id=${snapshot.id} AND workspace_id=${who.workspace_id}`;
    return json(live ? "checkout_created" : "test_checkout_created", 201, { url: session.url });
  }

  /** A sale reported by GHL. GHL is not proof of payment: the processor has to confirm the
   * amount, the currency and the buyer before any license is granted. */
  async function ghl(req: Request, tokensOnly = false): Promise<Response> {
    if (!config.enabled || config.ghlSecret.length < 32) return json("not_commissioned", 503);
    // Hashing first gives equal lengths, so the comparison leaks nothing about the secret.
    const given = await hashActivationToken(req.headers.get("x-trinity-ghl-secret") ?? "");
    if (given !== (await hashActivationToken(config.ghlSecret)))
      return json("invalid_signature", 401);
    const raw = await req.text();
    if (raw.length > 16_000) return json("body_too_large", 413);
    let sale: Record<string, unknown>;
    try {
      sale = JSON.parse(raw);
    } catch {
      return json("invalid_sale", 400);
    }
    const { eventId, paymentId, skus } = sale ?? {};
    const email = typeof sale?.["email"] === "string" ? sale["email"].trim().toLowerCase() : "";
    if (
      typeof eventId !== "string" ||
      !eventId ||
      eventId.length > 200 ||
      typeof paymentId !== "string" ||
      !/^pi_[A-Za-z0-9_]{1,200}$/.test(paymentId) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !Array.isArray(skus) ||
      !skus.length ||
      new Set(skus).size !== skus.length ||
      !skus.every((s) => typeof s === "string" && productBySku(s))
    )
      return json("invalid_sale", 400);
    const tokenSale = skus.every((s) => productBySku(s as string)!.kind === "credit");
    // While plans are monthly, the only one-time sales accepted are token packs.
    if (tokensOnly && !tokenSale) return json("use_subscription_report", 409);
    const record = (outcome: string, tx = db) =>
      tx`INSERT INTO ghl_sales(event_id,email,skus,payment_id,outcome)
        VALUES(${eventId},${email},${JSON.stringify(skus)}::text::jsonb,${paymentId},${outcome})
        ON CONFLICT(event_id) DO UPDATE SET outcome=excluded.outcome,received_at=now()
        WHERE ghl_sales.email=excluded.email AND ghl_sales.payment_id=excluded.payment_id
          AND ghl_sales.skus=excluded.skus AND ghl_sales.outcome<>'applied'`;
    const sessions = await stripe(
      "checkout/sessions?payment_intent=" + encodeURIComponent(paymentId),
    );
    const own = sessions.data?.[0]?.id;
    if (own && (await db`SELECT 1 FROM checkout_orders WHERE session_id=${own}`).length) {
      await record("checkout");
      return json("handled_by_checkout");
    }
    const pi = await stripe(
      "payment_intents/" + encodeURIComponent(paymentId) + "?expand[]=latest_charge",
    );
    const total = (skus as string[]).reduce((n, s) => n + productBySku(s)!.price.amount, 0);
    const payer = pi.receipt_email ?? pi.latest_charge?.billing_details?.email;
    if (
      pi.livemode !== live ||
      pi.status !== "succeeded" ||
      pi.currency !== "usd" ||
      pi.amount_received !== total ||
      String(payer ?? "").toLowerCase() !== email ||
      (await processorState(paymentId)) !== "paid"
    ) {
      await record("unverified");
      return json("payment_unverified", 409);
    }
    const outcome = await db.begin(async (tx) => {
      const [c] =
        await tx`INSERT INTO customers(email) VALUES(${email}) ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id`;
      await tx`INSERT INTO workspaces(customer_id) VALUES(${c.id}) ON CONFLICT(customer_id) DO NOTHING`;
      const [w] = await tx`SELECT id,license_expires_at,
        effective_workspace_tier(tier,license_expires_at) AS tier,
        EXISTS(SELECT 1 FROM recurring_licenses r WHERE r.workspace_id=workspaces.id) AS subscribed
        FROM workspaces WHERE customer_id=${c.id} FOR UPDATE`;
      // A subscriber with a running plan can top up; any other expiring plan needs a person.
      if (w.license_expires_at !== null && !(tokenSale && w.subscribed && w.tier)) {
        await record("review", tx);
        return "review";
      }
      const [order] =
        await tx`INSERT INTO checkout_orders(customer_id,workspace_id,skus,price_ids,payment_id,paid_minor,state)
        VALUES(${c.id},${w.id},${JSON.stringify(skus)}::text::jsonb,'{}'::jsonb,${paymentId},${total},'paid')
        ON CONFLICT(payment_id) DO NOTHING RETURNING id`;
      if (!order) {
        await record("duplicate", tx);
        return "duplicate";
      }
      const projection = await reproject(tx, c.id, w.id);
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind) VALUES(${c.id},${w.id},'ghl_sale_provisioned')`;
      const outcome = projection.review.some((r) => r.orderId === order.id) ? "review" : "applied";
      if (outcome === "applied" && projection.tier)
        await tx`INSERT INTO activation_deliveries(order_id) VALUES(${order.id}) ON CONFLICT DO NOTHING`;
      await record(outcome, tx);
      return outcome;
    });
    return json(outcome);
  }

  return { intake, checkout, ghl };
}

/** Sales that need a person: GHL reports without a license, and licenses GHL never reported. */
export async function reconcileSales(db: SQL) {
  const unmatched = await db`SELECT event_id,email,payment_id,outcome,received_at FROM ghl_sales
    WHERE outcome NOT IN ('applied','duplicate','checkout') ORDER BY received_at DESC LIMIT 500`;
  const unreported = await db`SELECT o.payment_id,c.email,o.state,o.created_at
    FROM checkout_orders o JOIN customers c ON c.id=o.customer_id
    WHERE o.state='paid' AND NOT EXISTS(SELECT 1 FROM ghl_sales g WHERE g.payment_id=o.payment_id)
    ORDER BY o.created_at DESC LIMIT 500`;
  const delivery = await db`SELECT order_id,state,attempts,next_at FROM activation_deliveries
    WHERE state IN ('pending','sending','failed','cancelled') ORDER BY next_at LIMIT 500`;
  const recurringDelivery =
    await db`SELECT subscription_id,state,attempts,next_at FROM recurring_activation_deliveries
    WHERE state IN ('pending','sending','failed','cancelled') ORDER BY next_at LIMIT 500`;
  return {
    unmatched: [...unmatched],
    unreported: [...unreported],
    delivery: [...delivery],
    recurringDelivery: [...recurringDelivery],
  };
}
