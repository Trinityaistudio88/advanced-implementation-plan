import { SQL } from "bun";
import { expect, test } from "bun:test";
import { PACK_MILLIUNITS, readCredits } from "./credits";
import { inferencePorts } from "./intelligence";
import { productBySku, type Sku } from "../../src/domain/pricing";
import type { RoutableModel } from "../../src/domain/intelligence-router";

const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: "trinity_one",
  username: "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 4,
});
const model: RoutableModel = {
  id: "mock-managed",
  connectionId: "sandbox",
  mode: "managed",
  tasks: ["chat"],
  healthy: true,
  enabled: true,
  inputWeight: 1000,
  outputWeight: 1000,
  cacheWeight: 1000,
};
async function fixture() {
  const [c] =
    await db`INSERT INTO customers(email) VALUES(${crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [w] =
    await db`INSERT INTO workspaces(customer_id,tier) VALUES(${c.id},'essential') RETURNING id`;
  return { customer_id: c.id, workspace_id: w.id };
}
type Who = Awaited<ReturnType<typeof fixture>>;
async function order(who: Who, sku: Sku, state = "paid") {
  const [r] =
    await db`INSERT INTO checkout_orders(customer_id,workspace_id,skus,price_ids,payment_id,paid_minor,state)
    VALUES(${who.customer_id},${who.workspace_id},${JSON.stringify([sku])}::text::jsonb,'{}'::jsonb,${crypto.randomUUID()},${productBySku(sku)!.price.amount},${state}) RETURNING id`;
  return r.id;
}
const mock = async () => ({ text: "synthetic", usage: { input: 1, output: 1, cachedInput: 0 } });
const request = (who: Who) => ({
  customerId: who.customer_id,
  workspaceId: who.workspace_id,
  requestId: crypto.randomUUID(),
});

test("verified credit packs repeat; pending, refunded and unauthorized packs do not grant", async () => {
  const a = await fixture();
  const b = await fixture();
  await order(a, "TRI-ESSENTIAL");
  await order(a, "TRI-CREDIT-69");
  const second = await order(a, "TRI-CREDIT-69");
  await order(a, "TRI-CREDIT-69", "pending");
  await order(b, "TRI-CREDIT-69");
  expect((await readCredits(db, a))?.granted).toBe((2n * PACK_MILLIUNITS).toString());
  expect((await readCredits(db, b))?.granted).toBe("0");
  await db`UPDATE checkout_orders SET state='refunded' WHERE id=${second}`;
  expect((await readCredits(db, a))?.available).toBe(PACK_MILLIUNITS.toString());
});

test("managed sandbox reservation prevents concurrent overspend, settles usage and retains refund shortfall", async () => {
  const a = await fixture();
  const b = await fixture();
  await order(a, "TRI-ESSENTIAL");
  const pack = await order(a, "TRI-CREDIT-69");
  const disabled = inferencePorts(db, a, 10, mock);
  expect(await disabled.reserve(request(a), model, 1000)).toBeNull();
  const ports = inferencePorts(db, a, 10, mock, true);
  expect(await ports.reserve(request(b), model, 1000)).toBeNull();
  const maximum = 400_000_000_000;
  const results = await Promise.all([
    ports.reserve(request(a), model, maximum),
    ports.reserve(request(a), model, maximum),
  ]);
  const ids = results.filter((x): x is string => x !== null);
  expect(ids).toHaveLength(1);
  expect((await readCredits(db, a))?.held).toBe(String(maximum));
  await ports.settle(ids[0]!, 100_000_000_000, { input: 100_000_000, output: 0, cachedInput: 0 });
  expect((await readCredits(db, a))?.available).toBe("525000000000");
  const uncertain = await ports.reserve(request(a), model, maximum);
  expect(uncertain).not.toBeNull();
  await ports.review(uncertain!);
  await db`UPDATE checkout_orders SET state='refunded' WHERE id=${pack}`;
  const balance = await readCredits(db, a);
  expect(balance?.granted).toBe("0");
  expect(balance?.available).toBe("0");
  expect(balance?.shortfall).toBe("500000000000");
  expect(await ports.reserve(request(a), model, 1)).toBeNull();
  expect((await readCredits(db, b))?.held).toBe("0");
});
