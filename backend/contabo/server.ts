import { command } from "./command";
import { SQL } from "bun";
import { operations } from "./operations";
import { automation } from "./automation";
import { intelligence } from "./intelligence";
import { workforce } from "./workforce";
import { actions } from "./actions";
import { isHook, studio, webhook } from "./studio";
import { callbackPage } from "./google-oauth";
import { connections } from "./connections";
import { budget } from "./budget";
import { objectives } from "./objectives";
import { decodePacks, decodeSkus, verifiedOrders } from "./orders";
import { buildOrder, type PackId, type Sku } from "../../src/domain/pricing";
import { projectFulfillment } from "../../src/domain/fulfillment";
import {
  createStripeIntake,
  type CheckoutSnapshot,
  type ProcessorCheckout,
} from "../../src/server/stripe-intake.server";
import { hashActivationToken } from "../../src/server/activation.server";
import type { Tier } from "../../src/domain/types";

const env = Bun.env;
const db = new SQL({
  hostname: env["DB_HOST"] ?? "database",
  database: env["DB_NAME"] ?? "trinity_one",
  username: env["DB_USER"] ?? "trinity_one_app",
  password: env["DB_PASSWORD"] ?? "",
  port: 5432,
  max: 8,
});
const appUrl = env["PUBLIC_APP_URL"] ?? "";
const stripeKey = env["STRIPE_TEST_SECRET"] ?? "";
const stripeEnabled =
  /^(rk|sk)_test_/.test(stripeKey) &&
  Boolean(env["STRIPE_TEST_WEBHOOK_SECRET"]) &&
  appUrl.startsWith("https://");
const priceIds: Record<string, string> = JSON.parse(env["STRIPE_TEST_PRICE_IDS_JSON"] || "{}");
const randomToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const tiers = ["essential", "pro", "omni"];
async function stripe(path: string, form?: URLSearchParams, idempotency?: string) {
  if (!stripeEnabled) throw new Error("stripe_not_configured");
  const headers: Record<string, string> = {
    authorization: "Bearer " + stripeKey,
    "stripe-version": "2026-12-16.endive",
  };
  if (form) headers["content-type"] = "application/x-www-form-urlencoded";
  if (idempotency) headers["idempotency-key"] = idempotency;
  const res = await fetch("https://api.stripe.com/v1/" + path, {
    method: form ? "POST" : "GET",
    headers,
    body: form ? form.toString() : null,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error("processor_unavailable");
  return await res.json();
}
async function identity(req: Request) {
  const token = req.headers
    .get("cookie")
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("trinity_one_session="))
    ?.slice("trinity_one_session=".length);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const h = await hashActivationToken(token);
  const [row] =
    await db`SELECT c.id AS customer_id,c.email,w.id AS workspace_id,w.tier,w.packs,w.paused
    FROM sessions s JOIN customers c ON c.id=s.customer_id JOIN workspaces w ON w.customer_id=c.id
    WHERE s.hash=${h} AND s.expires_at>now() AND s.revoked_at IS NULL`;
  return row ?? null;
}
async function reproject(tx: SQL, customerId: string, workspaceId: string) {
  const orders = await verifiedOrders(tx, { customer_id: customerId, workspace_id: workspaceId });
  const projection = projectFulfillment(customerId, workspaceId, orders);
  await tx`UPDATE workspaces SET tier=${projection.tier},packs=${JSON.stringify(projection.packs)}::text::jsonb WHERE id=${workspaceId} AND customer_id=${customerId}`;
  return projection;
}
async function processorState(paymentId: string) {
  const pi = await stripe(
    "payment_intents/" + encodeURIComponent(paymentId) + "?expand[]=latest_charge",
  );
  const charge = pi.latest_charge;
  if (pi.livemode !== false || !charge || typeof charge !== "object")
    throw new Error("payment_unverified");
  if (charge.disputed) return "disputed" as const;
  if (charge.refunded) return "refunded" as const;
  if (charge.amount_refunded > 0) return "partial_refund" as const;
  return "paid" as const;
}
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
        paymentState: s.payment_status === "paid" ? await processorState(s.payment_intent) : "paid",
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
        if (current.state !== "pending") return "duplicate";
        await tx`UPDATE checkout_orders SET state=${order.state},payment_id=${order.paymentId},paid_minor=${order.paidMinor} WHERE id=${order.id}`;
        const projection = await reproject(tx, order.customerId, order.workspaceId);
        await tx`INSERT INTO audit_events(customer_id,workspace_id,kind) VALUES(${order.customerId},${order.workspaceId},'payment_reprojected')`;
        return projection.review.some((r) => r.orderId === order.id) ? "review" : "applied";
      });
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
      if (charge.livemode !== false || typeof charge.payment_intent !== "string")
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
  { enabled: stripeEnabled, secret: env["STRIPE_TEST_WEBHOOK_SECRET"] ?? "" },
);

async function handle(req: Request) {
  const url = new URL(req.url),
    path = url.pathname;
  if (path === "/health") {
    await db`SELECT 1`;
    return json("healthy", 200, { stripeTestConfigured: stripeEnabled });
  }
  if (path === "/v1/webhooks/stripe") return intake(req);
  // Signed machine-to-machine events carry no browser origin.
  if (isHook(path)) return webhook(db, req, path);
  // This API is designed for a same-origin HTTPS reverse proxy, not cross-origin browser calls.
  if (req.method !== "GET" && (!appUrl || req.headers.get("origin") !== new URL(appUrl).origin))
    return json("origin_denied", 403);
  if (path === "/v1/auth/request" && req.method === "POST") {
    if (!env["AUTH_DELIVERY_URL"]?.startsWith("https://") || !env["AUTH_DELIVERY_TOKEN"])
      return json("delivery_not_configured", 503);
    const { email: raw } = await req.json();
    const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return json("invalid_email", 400);
    const token = randomToken(),
      hash = await hashActivationToken(token);
    const allowed = await db.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${email}))`;
      const [r] =
        await tx`SELECT count(*)::int AS n FROM login_tokens WHERE email=${email} AND expires_at>now()-interval '15 minutes'`;
      if (r.n >= 3) return false;
      await tx`INSERT INTO login_tokens(hash,email,expires_at) VALUES(${hash},${email},now()+interval '15 minutes')`;
      return true;
    });
    if (allowed) {
      const r = await fetch(env["AUTH_DELIVERY_URL"], {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + env["AUTH_DELIVERY_TOKEN"],
        },
        body: JSON.stringify({ email, token, expiresInMinutes: 15, product: "TRINITY-ONE" }),
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) return json("delivery_unavailable", 503);
    }
    return json("check_email", 202);
  }
  if (path === "/v1/auth/consume" && req.method === "POST") {
    const { token } = await req.json();
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      return json("invalid_token", 401);
    const h = await hashActivationToken(token),
      session = randomToken(),
      sh = await hashActivationToken(session);
    const result = await db.begin(async (tx) => {
      const [t] =
        await tx`UPDATE login_tokens SET consumed_at=now() WHERE hash=${h} AND consumed_at IS NULL AND expires_at>now() RETURNING email`;
      if (!t) return null;
      const [c] =
        await tx`INSERT INTO customers(email) VALUES(${t.email}) ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id`;
      await tx`INSERT INTO workspaces(customer_id) VALUES(${c.id}) ON CONFLICT(customer_id) DO NOTHING`;
      await tx`INSERT INTO sessions(hash,customer_id,expires_at) VALUES(${sh},${c.id},now()+interval '7 days')`;
      return c;
    });
    if (!result) return json("invalid_token", 401);
    return new Response(JSON.stringify({ code: "authenticated" }), {
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "set-cookie":
          "trinity_one_session=" +
          session +
          "; Max-Age=604800; Path=/v1; Secure; HttpOnly; SameSite=Strict",
      },
    });
  }
  if (path === "/v1/actions/oauth/callback" && req.method === "GET") return callbackPage();
  const who = await identity(req);
  if (!who) return json("authentication_required", 401);
  if (path === "/v1/guardian/pause" && req.method === "POST") {
    const { paused } = await req.json();
    if (typeof paused !== "boolean") return json("invalid_pause", 400);
    await db.begin(async (tx) => {
      await tx`UPDATE workspaces SET paused=${paused} WHERE id=${who.workspace_id} AND customer_id=${who.customer_id}`;
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind) VALUES(${who.customer_id},${who.workspace_id},${paused ? "emergency_paused" : "emergency_resumed"})`;
    });
    return json("ok", 200, { paused });
  }
  if (path === "/v1/auth/logout" && req.method === "POST") {
    const token = req.headers
      .get("cookie")
      ?.split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith("trinity_one_session="))
      ?.slice("trinity_one_session=".length);
    if (!token) return json("authentication_required", 401);
    const hash = await hashActivationToken(token);
    await db`UPDATE sessions SET revoked_at=now() WHERE hash=${hash} AND customer_id=${who.customer_id}`;
    return new Response(JSON.stringify({ code: "signed_out" }), {
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "set-cookie":
          "trinity_one_session=; Max-Age=0; Path=/v1; Secure; HttpOnly; SameSite=Strict",
      },
    });
  }
  const runtime =
    (await operations(db, req, who, path)) ??
    (await automation(db, req, who, path)) ??
    (await connections(db, req, who, path)) ??
    (await intelligence(db, req, who, path)) ??
    (await workforce(db, req, who, path)) ??
    (await actions(db, req, who, path)) ??
    (await studio(db, req, who, path)) ??
    (await budget(db, req, who, path)) ??
    (await objectives(db, req, who, path)) ??
    (await command(db, req, who, path));
  if (runtime) return runtime;
  if (path === "/v1/me" && req.method === "GET")
    return json("ok", 200, {
      workspaceId: who.workspace_id,
      email: who.email,
      tier: who.tier,
      packs: who.packs,
      paused: who.paused,
    });
  if (path === "/v1/checkout" && req.method === "POST") {
    if (!stripeEnabled) return json("stripe_test_not_configured", 503);
    const { targetTier, packs = [], creditPack = false } = await req.json();
    if (
      (targetTier !== null && !tiers.includes(targetTier)) ||
      typeof creditPack !== "boolean" ||
      !Array.isArray(packs) ||
      packs.some((p) => p !== "quickstart")
    )
      return json("invalid_order", 400);
    if (creditPack && env["TRINITY_CREDIT_PACK_TEST_ENABLED"] !== "true")
      return json("credit_pack_not_commissioned", 503);
    const snapshot = await db.begin(async (tx) => {
      const [w] =
        await tx`SELECT *,packs::text AS packs_json FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
      const quote = buildOrder({
        currentTier: w.tier as Tier | null,
        targetTier,
        packs: packs as PackId[],
        ownedPacks: decodePacks(w.packs_json),
        creditPack,
      });
      if (!quote.ok || (!w.tier && !targetTier) || w.paused) return null;
      const skus = quote.value.items.map((i) => i.sku);
      if (skus.some((s) => !/^price_/.test(priceIds[s] ?? ""))) return null;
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
      success_url: appUrl + "/license",
      cancel_url: appUrl + "/plans",
      integration_identifier: "trinity-one-" + snapshot.id.replaceAll("-", "").slice(0, 8),
    });
    decodeSkus(snapshot.skus_json).forEach((sku: Sku, index: number) => {
      form.set("line_items[" + index + "][price]", priceIds[sku]!);
      form.set("line_items[" + index + "][quantity]", "1");
    });
    const checkout = await stripe("checkout/sessions", form, "trinity-one-checkout-" + snapshot.id);
    if (checkout.livemode !== false || !checkout.url) throw new Error("checkout_unverified");
    await db`UPDATE checkout_orders SET session_id=${checkout.id},stripe_customer_id=${customer.id} WHERE id=${snapshot.id} AND workspace_id=${who.workspace_id}`;
    return json("test_checkout_created", 201, { url: checkout.url });
  }
  if (path === "/v1/memory") {
    // Read the body first: a slow client must never hold the workspace row lock or a pool slot.
    const input = req.method === "POST" || req.method === "DELETE" ? await req.json() : {};
    return db.begin(async (tx) => {
      const [w] =
        await tx`SELECT tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
      if (!w?.tier || w.paused) return json("not_authorized", 403);
      await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
      if (req.method === "GET") {
        const rows =
          await tx`SELECT id,content,created_at FROM memory_records WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND NOT sensitive ORDER BY created_at DESC LIMIT 100`;
        return json("ok", 200, { records: rows });
      }
      if (req.method === "POST") {
        const { content, consent, sensitive } = input;
        if (
          typeof content !== "string" ||
          !content.trim() ||
          content.length > 12000 ||
          consent !== true ||
          sensitive === true
        )
          return json("invalid_memory", 400);
        const [row] =
          await tx`INSERT INTO memory_records(customer_id,workspace_id,content,consent) VALUES(${who.customer_id},${who.workspace_id},${content},true) RETURNING id`;
        return json("stored", 201, { id: row.id });
      }
      if (req.method === "DELETE") {
        const { id } = input;
        if (
          typeof id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        )
          return json("invalid_id", 400);
        const [record] =
          await tx`DELETE FROM memory_records WHERE id=${id} AND customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} RETURNING id`;
        return record ? json("deleted") : json("not_found", 404);
      }
      return json("method_not_allowed", 405);
    });
  }
  return json("not_found", 404);
}
Bun.serve({
  port: Number(env["PORT"] ?? 8080),
  hostname: "0.0.0.0",
  maxRequestBodySize: 256 * 1024,
  fetch: async (req) => {
    try {
      return await handle(req);
    } catch {
      return json("request_failed", 503);
    }
  },
});
