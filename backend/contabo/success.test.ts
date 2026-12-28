import { expect, test } from "bun:test";
import { success } from "./success";
import { db, fixture } from "./studio-testkit";

test("diagnostics and support see only the caller's own workspace", async () => {
  const who = await fixture();
  const other = await fixture();
  await db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${other.customer_id},true),set_config('trinity.workspace_id',${other.workspace_id},true)`;
    await tx`INSERT INTO mcp_connections(customer_id,workspace_id,name,url,status)
      VALUES(${other.customer_id},${other.workspace_id},'Other private app','https://example.com/','error')`;
  });
  const get = async (identity: typeof who) =>
    (await success(db, new Request("https://t/v1/success"), identity, "/v1/success"))!.json();
  const mine = await get(who);
  expect(JSON.stringify(mine)).not.toContain("Other private app");
  expect(mine.steps.find((s: { id: string }) => s.id === "license").done).toBe(true);
  expect(
    (await get(other)).problems.find((p: { code: string }) => p.code === "connection_failed")
      .detail,
  ).toBe("Other private app");

  let sent = "";
  const ask = async (identity: typeof who, question: unknown) =>
    (await success(
      db,
      new Request("https://t/v1/success/ask", {
        method: "POST",
        body: JSON.stringify({ requestId: crypto.randomUUID(), question }),
      }),
      identity,
      "/v1/success/ask",
      async (_db, _who, _tier, input) => {
        sent = input.message;
        return {
          ok: true,
          modelId: "m",
          text: "Press Refresh.",
          usage: { input: 1, output: 1, cachedInput: 0 },
        };
      },
    ))!;
  expect((await (await ask(other, "Why is my app failing?")).json()).text).toBe("Press Refresh.");
  expect(sent).toContain("connection_failed");
  expect((await ask(who, "")).status).toBe(400);
});
