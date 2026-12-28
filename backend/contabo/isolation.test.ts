import { SQL } from "bun";
import { expect, test } from "bun:test";
const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: "trinity_one",
  username: "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 2,
});
test("dedicated runtime role cannot bypass RLS, read or mutate another customer's personal memory", async () => {
  const [role] = await db`SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`;
  expect(role.rolsuper).toBe(false);
  expect(role.rolbypassrls).toBe(false);
  const [a] =
    await db`INSERT INTO customers(email) VALUES(${"a-" + crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [b] =
    await db`INSERT INTO customers(email) VALUES(${"b-" + crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [wa] = await db`INSERT INTO workspaces(customer_id) VALUES(${a.id}) RETURNING id`;
  const [wb] = await db`INSERT INTO workspaces(customer_id) VALUES(${b.id}) RETURNING id`;
  const id = await db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${a.id},true),set_config('trinity.workspace_id',${wa.id},true)`;
    const [m] =
      await tx`INSERT INTO memory_records(customer_id,workspace_id,content,consent) VALUES(${a.id},${wa.id},'private test',true) RETURNING id`;
    expect((await tx`SELECT id FROM memory_records`).length).toBe(1);
    return m.id;
  });
  expect((await db`SELECT id FROM memory_records WHERE id=${id}`).length).toBe(0);
  await db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${b.id},true),set_config('trinity.workspace_id',${wb.id},true)`;
    expect((await tx`SELECT id FROM memory_records WHERE id=${id}`).length).toBe(0);
    expect((await tx`DELETE FROM memory_records WHERE id=${id} RETURNING id`).length).toBe(0);
  });
  await expect(
    db.begin(async (tx) => {
      await tx`SELECT set_config('trinity.customer_id',${b.id},true),set_config('trinity.workspace_id',${wb.id},true)`;
      await tx`INSERT INTO memory_records(customer_id,workspace_id,content,consent) VALUES(${a.id},${wa.id},'attack',true)`;
    }),
  ).rejects.toThrow();
  await db.close();
});
