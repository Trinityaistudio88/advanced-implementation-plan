import type { SQL } from "bun";
import type { OperationIdentity } from "./operations";
import { decodeSkus } from "./orders";

type CheckoutIdentity = OperationIdentity & { email: string };
type Stripe = (path: string, form?: URLSearchParams, idempotency?: string) => Promise<unknown>;
type Snapshot = {
  id: string;
  skus_json: string;
  price_ids_json: string;
  stripe_customer_id: string | null;
  session_id: string | null;
  created_at: Date | string;
};
type Result = { code: string; status: number; url?: string };
type ProcessorObject = {
  id?: unknown;
  customer?: unknown;
  livemode?: unknown;
  status?: unknown;
  payment_status?: unknown;
  url?: unknown;
};
const customerId = (value: unknown): value is string =>
  typeof value === "string" && /^cus_[a-zA-Z0-9]+$/.test(value);
const sessionId = (value: unknown): value is string =>
  typeof value === "string" && /^cs_test_[a-zA-Z0-9]+$/.test(value);

export function checkoutResumeWindow(createdAt: Date | string, now = Date.now()) {
  const age = now - new Date(createdAt).getTime();
  return Number.isFinite(age) && age >= 0 && age < 23 * 60 * 60 * 1000;
}

function verifiedSession(raw: unknown, customer: string, expected?: string) {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as ProcessorObject;
  if (
    data.livemode !== false ||
    !sessionId(data.id) ||
    (expected && data.id !== expected) ||
    data.customer !== customer
  )
    return null;
  return data;
}

function openUrl(data: ProcessorObject): string | null {
  if (data.status !== "open" || data.payment_status !== "unpaid" || typeof data.url !== "string")
    return null;
  try {
    const url = new URL(data.url);
    return url.protocol === "https:" &&
      url.hostname === "checkout.stripe.com" &&
      !url.username &&
      !url.password &&
      !url.port
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export async function pendingCheckout(db: SQL, who: OperationIdentity): Promise<Snapshot | null> {
  const [row] =
    await db`SELECT id,skus::text AS skus_json,price_ids::text AS price_ids_json,stripe_customer_id,session_id,created_at
      FROM checkout_orders WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND state='pending'`;
  return (row as Snapshot | undefined) ?? null;
}

/** Never recreates an identified session. Unidentified attempts are resumed only inside
 * the conservative idempotency window, with the immutable saved SKU and price mapping. */
export async function resumeCheckout(
  db: SQL,
  who: CheckoutIdentity,
  processor: Stripe,
  appUrl: string,
  expectedOrderId?: string,
): Promise<Result> {
  const snapshot = await pendingCheckout(db, who);
  if (!snapshot || (expectedOrderId && snapshot.id !== expectedOrderId))
    return { code: "no_pending_checkout", status: 404 };
  const [workspace] =
    await db`SELECT paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id}`;
  if (!workspace || workspace.paused) return { code: "not_authorized", status: 403 };
  let customer = snapshot.stripe_customer_id;
  if (snapshot.session_id) {
    if (!sessionId(snapshot.session_id) || !customerId(customer))
      return { code: "checkout_review_required", status: 409 };
    const data = verifiedSession(
      await processor("checkout/sessions/" + snapshot.session_id),
      customer,
      snapshot.session_id,
    );
    const url = data ? openUrl(data) : null;
    return url
      ? { code: "test_checkout_resumed", status: 200, url }
      : { code: "checkout_review_required", status: 409 };
  }
  if (!checkoutResumeWindow(snapshot.created_at))
    return { code: "checkout_review_required", status: 409 };
  if (!customer) {
    const raw = await processor(
      "customers",
      new URLSearchParams({ email: who.email }),
      "trinity-one-customer-" + who.customer_id,
    );
    if (!raw || typeof raw !== "object") return { code: "checkout_review_required", status: 409 };
    const data = raw as ProcessorObject;
    if (data.livemode !== false || !customerId(data.id))
      return { code: "checkout_review_required", status: 409 };
    customer = data.id;
  }
  if (!customerId(customer)) return { code: "checkout_review_required", status: 409 };
  const [savedCustomer] = await db`UPDATE checkout_orders SET stripe_customer_id=${customer}
      WHERE id=${snapshot.id} AND customer_id=${who.customer_id} AND workspace_id=${who.workspace_id}
      AND state='pending' AND (stripe_customer_id IS NULL OR stripe_customer_id=${customer}) RETURNING id`;
  if (!savedCustomer) return { code: "checkout_review_required", status: 409 };
  const prices: Record<string, unknown> = JSON.parse(snapshot.price_ids_json);
  const skus = decodeSkus(snapshot.skus_json);
  if (
    !skus.length ||
    skus.some(
      (sku) =>
        typeof prices[sku] !== "string" || !/^price_[a-zA-Z0-9_]+$/.test(prices[sku] as string),
    )
  )
    return { code: "checkout_review_required", status: 409 };
  const form = new URLSearchParams({
    mode: "payment",
    customer,
    success_url: appUrl + "/license",
    cancel_url: appUrl + "/plans",
    integration_identifier: "trinity-one-" + snapshot.id.replaceAll("-", "").slice(0, 8),
  });
  skus.forEach((sku, index) => {
    form.set("line_items[" + index + "][price]", prices[sku] as string);
    form.set("line_items[" + index + "][quantity]", "1");
  });
  const data = verifiedSession(
    await processor("checkout/sessions", form, "trinity-one-checkout-" + snapshot.id),
    customer,
  );
  if (!data || !sessionId(data.id)) return { code: "checkout_review_required", status: 409 };
  const [saved] = await db`UPDATE checkout_orders SET session_id=${data.id} WHERE id=${snapshot.id}
      AND customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND state='pending'
      AND stripe_customer_id=${customer} AND (session_id IS NULL OR session_id=${data.id}) RETURNING id`;
  const url = saved ? openUrl(data) : null;
  return url
    ? { code: "test_checkout_created", status: 201, url }
    : { code: "checkout_review_required", status: 409 };
}
