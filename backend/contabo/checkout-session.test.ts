import { expect, test } from "bun:test";
import { db, fixture } from "./studio-testkit";
import { checkoutResumeWindow, resumeCheckout } from "./checkout-session";

const appUrl = "https://test.invalid";

async function pending(ageHours = 0) {
  const identity = await fixture();
  const who = { ...identity, email: "customer@test.invalid" };
  const [order] =
    await db`INSERT INTO checkout_orders(customer_id,workspace_id,skus,price_ids,created_at)
    VALUES(${who.customer_id},${who.workspace_id},'["TRI-ESSENTIAL"]','{"TRI-ESSENTIAL":"price_frozen"}',now()-${ageHours}*interval '1 hour') RETURNING id`;
  return { who, id: order.id as string };
}

test("test checkout resume uses frozen prices, persists customer, and retrieves an existing session without creating again", async () => {
  const { who, id } = await pending();
  const calls: string[] = [];
  const response = {
    id: "cs_test_example",
    customer: "cus_example",
    livemode: false,
    status: "open",
    payment_status: "unpaid",
    url: "https://checkout.stripe.com/c/pay/cs_test_example",
  };
  const processor = async (path: string, form?: URLSearchParams, key?: string) => {
    calls.push(path);
    if (path === "customers") return { id: "cus_example", livemode: false };
    if (path === "checkout/sessions") {
      expect(form?.get("line_items[0][price]")).toBe("price_frozen");
      expect(key).toBe("trinity-one-checkout-" + id);
      expect(
        (await db`SELECT stripe_customer_id FROM checkout_orders WHERE id=${id}`)[0]
          ?.stripe_customer_id,
      ).toBe("cus_example");
    }
    return response;
  };
  expect((await resumeCheckout(db, who, processor, appUrl)).status).toBe(201);
  expect((await resumeCheckout(db, who, processor, appUrl)).status).toBe(200);
  expect(calls).toEqual(["customers", "checkout/sessions", "checkout/sessions/cs_test_example"]);
  expect((await db`SELECT state FROM checkout_orders WHERE id=${id}`)[0]?.state).toBe("pending");
  const foreign = await fixture();
  expect(
    (await resumeCheckout(db, { ...foreign, email: who.email }, processor, appUrl, id)).status,
  ).toBe(404);
});

test("unknown old checkout, foreign session, and non-test response fail closed", async () => {
  const stale = await pending(24);
  const never = async () => {
    throw new Error("must not contact processor");
  };
  expect((await resumeCheckout(db, stale.who, never, appUrl)).code).toBe(
    "checkout_review_required",
  );
  expect(checkoutResumeWindow(new Date(Date.now() - 23 * 60 * 60 * 1000))).toBe(false);
  const active = await pending();
  await db`UPDATE checkout_orders SET stripe_customer_id='cus_example',session_id='cs_test_reviewfixture' WHERE id=${active.id}`;
  const other = async () => ({ id: "cs_test_reviewfixture", customer: "cus_other", livemode: false });
  expect((await resumeCheckout(db, active.who, other, appUrl)).code).toBe(
    "checkout_review_required",
  );
  const live = async () => ({ id: "cs_test_reviewfixture", customer: "cus_example", livemode: true });
  expect((await resumeCheckout(db, active.who, live, appUrl)).code).toBe(
    "checkout_review_required",
  );
});
