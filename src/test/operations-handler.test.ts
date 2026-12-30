import { describe, expect, it } from "vitest";
import { operations } from "../../backend/contabo/operations";

const who = { customer_id: "customer-a", workspace_id: "workspace-a" };
const id = "12345678-abcd-1234-abcd-123456789012";
function fixture(tier: string, paused: boolean, found: boolean, kind = "task") {
  const calls: { sql: string; values: unknown[] }[] = [];
  const tx = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = strings.join("?");
    calls.push({ sql, values });
    if (sql.includes("FROM workspaces")) return [{ tier, paused }];
    if (sql.includes("FROM operation_items") && sql.includes("FOR UPDATE"))
      return found ? [{ id, kind, title: "Existing", due_at: null, completed_at: null }] : [];
    if (sql.includes("UPDATE operation_items"))
      return [{ id, scope: "personal", kind, title: "Updated", due_at: null, completed_at: null }];
    return [];
  };
  const db = { begin: (run: (t: typeof tx) => unknown) => run(tx) };
  return { db: db as unknown as Parameters<typeof operations>[0], calls };
}
const update = (patch: object) =>
  new Request("https://example.test/v1/operations/update", {
    method: "POST",
    body: JSON.stringify({ id, scope: "personal", ...patch }),
  });
describe("operation handler authorization and evidence", () => {
  it("denies paused and essential business updates before accessing item records", async () => {
    for (const [tier, paused, patch] of [
      ["pro", true, { title: "Updated" }],
      ["essential", false, { scope: "business", title: "Updated" }],
    ] as const) {
      const { db, calls } = fixture(tier, paused, true);
      const res = await operations(db, update(patch), who, "/v1/operations/update");
      expect(res?.status).toBe(403);
      expect(calls.some((c) => c.sql.includes("operation_items"))).toBe(false);
    }
  });
  it("scopes an item read by customer, workspace and context; returns not found without a mutation", async () => {
    const { db, calls } = fixture("pro", false, false);
    const res = await operations(db, update({ title: "Updated" }), who, "/v1/operations/update");
    expect(res?.status).toBe(404);
    const read = calls.find((c) => c.sql.includes("FROM operation_items"));
    expect(read?.values).toEqual([id, who.customer_id, who.workspace_id, "personal"]);
    expect(calls.some((c) => c.sql.includes("UPDATE operation_items"))).toBe(false);
  });
  it("restricts scoped lists and rejects an invalid scope", async () => {
    const { db, calls } = fixture("pro", false, true);
    const res = await operations(
      db,
      new Request("https://example.test/v1/operations?scope=business"),
      who,
      "/v1/operations",
    );
    expect(res?.status).toBe(200);
    for (const read of calls.filter((c) => /FROM operation_(plans|items)/.test(c.sql))) {
      expect(read.values).toContain(who.customer_id);
      expect(read.values).toContain(who.workspace_id);
      expect(read.values).toContain("business");
    }
    const invalid = await operations(
      db,
      new Request("https://example.test/v1/operations?scope=other"),
      who,
      "/v1/operations",
    );
    expect(invalid?.status).toBe(400);
  });
  it("records an accepted edit and refuses a reminder without a deadline", async () => {
    const first = fixture("pro", false, true);
    const res = await operations(
      first.db,
      update({ title: "Updated" }),
      who,
      "/v1/operations/update",
    );
    expect(res?.status).toBe(200);
    if (!res) throw new Error("Missing operation response");
    expect((await res.json()).item.title).toBe("Updated");
    expect(first.calls.some((c) => c.sql.includes("'operation_updated'"))).toBe(true);
    const reminder = fixture("pro", false, true, "reminder");
    expect(
      (await operations(reminder.db, update({ dueAt: null }), who, "/v1/operations/update"))
        ?.status,
    ).toBe(400);
  });
});
