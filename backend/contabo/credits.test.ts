import { SQL } from "bun";
import { expect, test } from "bun:test";
import { readCredits } from "./credits";
import { INCLUDED_TOKENS, packTokens } from "../../src/domain/ai-tokens";
import { inferencePorts } from "./intelligence";
import { productBySku, type Sku } from "../../src/domain/pricing";
import type { RoutableModel } from "../../src/domain/intelligence-router";

const PACK_MILLIUNITS = BigInt(packTokens("TRI-CREDIT-69")) * 1000n;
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
  expect((await readCredits(db, a))?.available).toBe(
    (PACK_MILLIUNITS + BigInt(INCLUDED_TOKENS.essential) * 1000n).toString(),
  );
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
  const maximum = 8_000_000_000;
  const results = await Promise.all([
    ports.reserve(request(a), model, maximum),
    ports.reserve(request(a), model, maximum),
  ]);
  const ids = results.filter((x): x is string => x !== null);
  expect(ids).toHaveLength(1);
  expect((await readCredits(db, a))?.held).toBe(String(maximum));
  await ports.settle(ids[0]!, 2_000_000_000, { input: 2_000_000, output: 0, cachedInput: 0 });
  expect((await readCredits(db, a))?.available).toBe("10500000000");
  const uncertain = await ports.reserve(request(a), model, maximum);
  expect(uncertain).not.toBeNull();
  await ports.review(uncertain!);
  await db`UPDATE checkout_orders SET state='refunded' WHERE id=${pack}`;
  const balance = await readCredits(db, a);
  expect(balance?.granted).toBe("0");
  expect(balance?.available).toBe("0");
  expect(balance?.shortfall).toBe("9500000000");
  expect(await ports.reserve(request(a), model, 1)).toBeNull();
  expect((await readCredits(db, b))?.held).toBe("0");
});

const essential = BigInt(INCLUDED_TOKENS.essential) * 1000n;

async function spend(who: Who, tokens: number) {
  const ports = inferencePorts(db, who, 100, mock, true);
  const id = await ports.reserve(request(who), model, tokens * 1000);
  if (id) await ports.settle(id, tokens * 1000, { input: tokens, output: 0, cachedInput: 0 });
  return id;
}

test("a one-time license gets its allowance once; last month's use still counts", async () => {
  const a = await fixture();
  expect(await spend(a, 300_000)).not.toBeNull();
  await db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${a.customer_id},true),set_config('trinity.workspace_id',${a.workspace_id},true)`;
    await tx`UPDATE inference_runs SET created_at=now()-interval '40 days'`;
  });
  expect((await readCredits(db, a))?.available).toBe((essential - 300_000_000n).toString());
  expect(await spend(a, 300_000)).toBeNull();
});

test("a subscription refills monthly and keeps bought tokens that were not used", async () => {
  const a = await fixture();
  await db`INSERT INTO recurring_licenses(subscription_id,customer_id,workspace_id,stripe_customer_id,state,next_check_at)
    VALUES(${"sub_" + crypto.randomUUID()},${a.customer_id},${a.workspace_id},'cus_test','active',now()+interval '1 day')`;
  await order(a, "TRI-TOKENS-S");
  // The allowance covers 500k of this; 200k comes from the pack.
  expect(await spend(a, 700_000)).not.toBeNull();
  expect((await readCredits(db, a))?.available).toBe("800000000");
  await db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${a.customer_id},true),set_config('trinity.workspace_id',${a.workspace_id},true)`;
    await tx`UPDATE inference_runs SET created_at=now()-interval '40 days'`;
  });
  expect((await readCredits(db, a))?.available).toBe((essential + 800_000_000n).toString());
});
