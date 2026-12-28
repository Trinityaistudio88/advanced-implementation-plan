import { SQL } from "bun";
import { expect, test } from "bun:test";
import { selectedMemory, validMemorySelection } from "./memory";
const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: "trinity_one",
  username: "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 2,
});
async function fixture() {
  const [c] =
    await db`INSERT INTO customers(email) VALUES(${crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [w] = await db`INSERT INTO workspaces(customer_id,tier) VALUES(${c.id},'pro') RETURNING id`;
  return { customer_id: c.id, workspace_id: w.id };
}
test("explicit memory selection rejects foreign, sensitive, duplicate and deleted records", async () => {
  const a = await fixture(),
    b = await fixture();
  const [normal, sensitive] = await db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${a.customer_id},true),set_config('trinity.workspace_id',${a.workspace_id},true)`;
    return tx`INSERT INTO memory_records(customer_id,workspace_id,content,consent,sensitive) VALUES(${a.customer_id},${a.workspace_id},'prefers concise replies',true,false),(${a.customer_id},${a.workspace_id},'sensitive record',true,true) RETURNING id`;
  });
  expect(validMemorySelection([normal.id, normal.id])).toBe(false);
  expect(validMemorySelection([])).toBe(true);
  const [workspace] =
    await db`SELECT customer_id,tier,paused FROM workspaces WHERE id=${a.workspace_id}`;
  expect(workspace.customer_id).toBe(a.customer_id);
  expect(workspace.tier).toBe("pro");
  expect(workspace.paused).toBe(false);
  expect(await selectedMemory(db, a, [])).toEqual([]);
  expect(await selectedMemory(db, a, [normal.id])).toEqual([
    { id: normal.id, content: "prefers concise replies" },
  ]);
  expect(await selectedMemory(db, b, [normal.id])).toBeNull();
  expect(await selectedMemory(db, a, [sensitive.id])).toBeNull();
  expect(await selectedMemory(db, a, [normal.id, sensitive.id])).toBeNull();
  await db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${a.customer_id},true),set_config('trinity.workspace_id',${a.workspace_id},true)`;
    await tx`DELETE FROM memory_records WHERE id=${normal.id}`;
  });
  expect(await selectedMemory(db, a, [normal.id])).toBeNull();
  await db`UPDATE workspaces SET paused=true WHERE id=${a.workspace_id}`;
  expect(await selectedMemory(db, a, [])).toBeNull();
});
