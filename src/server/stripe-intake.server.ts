import { productBySku, type Sku } from "../domain/pricing";
import type { VerifiedOrder } from "../domain/fulfillment";

const MAX_BODY = 256 * 1024;
const TOLERANCE_SECONDS = 300;
const encoder = new TextEncoder();
const hexDecode = (s: string) =>
  Uint8Array.from(s.match(/.{2}/g) ?? [], (pair) => parseInt(pair, 16));

export interface ProcessorEvent {
  id: string;
  type: string;
  livemode: boolean;
  objectId: string;
}

/** HMAC validation is over the exact raw bytes, never reserialized JSON. */
export async function verifyStripeEvent(
  raw: Uint8Array<ArrayBuffer>,
  signature: string,
  secret: string,
  nowSeconds: number,
): Promise<ProcessorEvent | null> {
  if (
    !secret ||
    raw.byteLength > MAX_BODY ||
    signature.length > 4096 ||
    !Number.isSafeInteger(nowSeconds)
  )
    return null;
  const fields = signature.split(",").map((field) => field.trim());
  const timestamps = fields.filter((field) => field.startsWith("t="));
  if (timestamps.length !== 1) return null;
  const timestamp = timestamps[0]?.slice(2) ?? "";
  if (!/^\d+$/.test(timestamp)) return null;
  const t = Number(timestamp);
  if (!Number.isSafeInteger(t) || Math.abs(nowSeconds - t) > TOLERANCE_SECONDS) return null;
  const signatures = fields
    .filter((field) => /^v1=[a-fA-F0-9]{64}$/.test(field))
    .map((field) => field.slice(3));
  if (!signatures.length) return null;
  const prefix = encoder.encode(timestamp + ".");
  const signed = new Uint8Array(prefix.length + raw.length);
  signed.set(prefix);
  signed.set(raw, prefix.length);
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const results = await Promise.all(
    signatures.map((digest) => crypto.subtle.verify("HMAC", key, hexDecode(digest), signed)),
  );
  if (!results.some(Boolean)) return null;
  try {
    const event = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    if (
      !event ||
      typeof event.id !== "string" ||
      !event.id.startsWith("evt_") ||
      typeof event.type !== "string" ||
      typeof event.livemode !== "boolean" ||
      typeof event.data?.object?.id !== "string"
    )
      return null;
    return {
      id: event.id,
      type: event.type,
      livemode: event.livemode,
      objectId: event.data.object.id,
    };
  } catch {
    return null;
  }
}

export interface CheckoutSnapshot {
  id: string;
  customerId: string;
  workspaceId: string;
  sequence: number;
  checkoutSessionId: string;
  stripeCustomerId: string;
  skus: readonly Sku[];
  priceIds: Readonly<Record<string, string>>;
}
export interface ProcessorCheckout {
  id: string;
  customerId: string;
  paymentId: string;
  livemode: boolean;
  status: "paid" | "unpaid";
  paymentState: VerifiedOrder["state"];
  currency: string;
  totalMinor: number;
  items: readonly { priceId: string; quantity: number; subtotalMinor: number }[];
}

/** Validates only against an immutable server checkout snapshot and freshly fetched processor facts. */
export function matchCheckout(
  snapshot: CheckoutSnapshot,
  payment: ProcessorCheckout,
  livemode = false,
): VerifiedOrder | null {
  if (
    payment.livemode !== livemode ||
    payment.status !== "paid" ||
    !payment.paymentId ||
    payment.id !== snapshot.checkoutSessionId ||
    payment.customerId !== snapshot.stripeCustomerId ||
    payment.currency.toUpperCase() !== "USD" ||
    !snapshot.customerId ||
    !snapshot.workspaceId ||
    !Number.isSafeInteger(snapshot.sequence) ||
    snapshot.sequence < 0 ||
    snapshot.skus.length === 0 ||
    new Set(snapshot.skus).size !== snapshot.skus.length ||
    payment.items.length !== snapshot.skus.length
  )
    return null;
  let expected = 0;
  const priceIds = new Set<string>();
  for (const sku of snapshot.skus) {
    const product = productBySku(sku);
    const priceId = snapshot.priceIds[sku];
    if (!product || !priceId || priceIds.has(priceId)) return null;
    priceIds.add(priceId);
    const line = payment.items.filter((item) => item.priceId === priceId);
    if (
      line.length !== 1 ||
      line[0]?.quantity !== 1 ||
      line[0].subtotalMinor !== product.price.amount
    )
      return null;
    expected += product.price.amount;
  }
  if (!Number.isSafeInteger(payment.totalMinor) || expected !== payment.totalMinor) return null;
  return {
    id: snapshot.id,
    customerId: snapshot.customerId,
    workspaceId: snapshot.workspaceId,
    sequence: snapshot.sequence,
    skus: snapshot.skus,
    paymentId: payment.paymentId,
    paidMinor: expected,
    currency: "USD",
    state: payment.paymentState,
  };
}

export interface CommerceIntakePorts {
  /** Fetch from the configured processor credentials; never source processor facts from webhook JSON. */
  retrieveCheckout(sessionId: string): Promise<ProcessorCheckout>;
  /** Load the server-generated checkout record by session ID. */
  findCheckout(sessionId: string): Promise<CheckoutSnapshot | null>;
  /** Atomically reserve unique event/payment IDs, lock tenant, persist order and reproject.
   * Must preserve revocation when an earlier paid event is replayed after a refund. */
  commit(eventId: string, order: VerifiedOrder): Promise<"applied" | "duplicate" | "review">;
  /** Re-fetch authoritative refund/dispute status then atomically reconcile matching purchase. */
  reconcileRisk(event: ProcessorEvent): Promise<void>;
  /** An unpaid session that timed out must stop blocking the next purchase. */
  expireCheckout?(sessionId: string): Promise<void>;
}

const PAYMENT_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]);
const RISK_EVENTS = new Set([
  "charge.refunded",
  "refund.created",
  "refund.updated",
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
]);

function reply(status: number, code: string) {
  return new Response(JSON.stringify({ code }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** Accepts only the mode it was configured for, so test events can never grant a live plan. */
export function createStripeIntake(
  ports: CommerceIntakePorts,
  config: { secret: string; enabled: boolean; livemode?: boolean },
) {
  const live = config.livemode ?? false;
  const wrongMode = () => reply(403, live ? "test_mode_disabled" : "live_mode_disabled");
  return async (request: Request, now = Math.floor(Date.now() / 1000)): Promise<Response> => {
    if (!config.enabled || !config.secret) return reply(503, "not_commissioned");
    if (request.method !== "POST") return reply(405, "method_not_allowed");
    const signature = request.headers.get("stripe-signature");
    if (!signature) return reply(401, "invalid_signature");
    const reader = request.body?.getReader();
    if (!reader) return reply(400, "missing_body");
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BODY) {
          await reader.cancel();
          return reply(413, "body_too_large");
        }
        chunks.push(value);
      }
      const raw = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        raw.set(chunk, offset);
        offset += chunk.length;
      }
      const event = await verifyStripeEvent(raw, signature, config.secret, now);
      if (!event) return reply(401, "invalid_signature");
      if (event.livemode !== live) return wrongMode();
      if (RISK_EVENTS.has(event.type)) {
        await ports.reconcileRisk(event);
        return reply(200, "reconciled");
      }
      const abandoned =
        event.type === "checkout.session.expired" ||
        event.type === "checkout.session.async_payment_failed";
      if (abandoned && ports.expireCheckout) {
        await ports.expireCheckout(event.objectId);
        return reply(200, "expired");
      }
      if (!PAYMENT_EVENTS.has(event.type)) return reply(200, "ignored");
      const snapshot = await ports.findCheckout(event.objectId);
      if (!snapshot) return reply(409, "unknown_checkout");
      const payment = await ports.retrieveCheckout(event.objectId);
      if (payment.livemode !== live) return wrongMode();
      if (payment.status === "unpaid") return reply(200, "awaiting_payment");
      const order = matchCheckout(snapshot, payment, live);
      if (!order) return reply(409, "checkout_mismatch");
      const outcome = await ports.commit(event.id, order);
      return reply(200, outcome);
    } catch {
      return reply(503, "retry_later");
    } finally {
      reader.releaseLock();
    }
  };
}
