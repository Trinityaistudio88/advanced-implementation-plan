import { SQL } from "bun";
import { expect, test } from "bun:test";
import { automation, processWorkspace } from "./automation";
import { operations } from "./operations";
const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: "trinity_one",
  username: "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 4,
});
async function fixture(tier = "pro") {
  const [c] =
    await db`INSERT INTO customers(email) VALUES(${crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [w] =
    await db`INSERT INTO workspaces(customer_id,tier) VALUES(${c.id},${tier}) RETURNING id`;
  return { customer_id: c.id, workspace_id: w.id };
}
const request = (path: string, body?: object) =>
  new Request(
    "https://unit.test" + path,
    body ? { method: "POST", body: JSON.stringify(body) } : { method: "GET" },
  );
const call = async (who: Awaited<ReturnType<typeof fixture>>, suffix: string, body?: object) => {
  const path = "/v1/automation" + suffix;
  return (await automation(db, request(path, body), who, path))!;
};
test("scheduled routine persists, obeys license/approval, runs exactly once across concurrent workers and skips missed occurrences", async () => {
  const a = await fixture(),
    b = await fixture(),
    essential = await fixture("essential");
  const start = new Date(Date.now() + 3600000);
  const payload = {
    requestId: crypto.randomUUID(),
    template: "daily_brief",
    title: "Operations briefing",
    scope: "business",
    cadenceHours: 24,
    startAt: start.toISOString(),
    approved: true,
  };
  expect((await call(a, "/create", { ...payload, approved: false })).status).toBe(400);
  expect((await call(essential, "/create", payload)).status).toBe(403);
  const created = await call(a, "/create", payload);
  expect(created.status).toBe(201);
  const { id } = await created.json();
  expect((await call(a, "/create", payload)).status).toBe(409);
  expect((await call(b, "/cancel", { id })).status).toBe(404);
  const time = new Date(start.getTime() + 3 * 86400000 + 60000);
  const results = await Promise.all([processWorkspace(db, a, time), processWorkspace(db, a, time)]);
  expect(results.reduce((n, r) => n + r.runs, 0)).toBe(1);
  expect((await processWorkspace(db, a, time)).runs).toBe(0);
  const snapshot = await (await call(a, "")).json();
  expect(snapshot.runs).toHaveLength(1);
  expect(snapshot.notifications).toHaveLength(1);
  expect(Date.parse(snapshot.schedules[0].next_at)).toBeGreaterThan(time.getTime());
  expect((await (await call(b, "")).json()).notifications).toHaveLength(0);
  expect((await call(b, "/read", { id: snapshot.notifications[0].id })).status).toBe(404);
  expect((await call(a, "/read", { id: snapshot.notifications[0].id })).status).toBe(200);
  await db`UPDATE workspaces SET paused=true WHERE id=${a.workspace_id}`;
  expect((await processWorkspace(db, a, new Date(time.getTime() + 86400000))).runs).toBe(0);
  await db`UPDATE workspaces SET paused=false,tier='essential' WHERE id=${a.workspace_id}`;
  expect((await processWorkspace(db, a, new Date(time.getTime() + 86400000))).runs).toBe(0);
});
test("approved personal reminder produces a single inbox notification even after repeated worker scans", async () => {
  const a = await fixture("essential"),
    start = new Date(Date.now() + 3600000);
  const planPath = "/v1/operations/plan",
    decisionPath = "/v1/operations/decision";
  const p = await operations(
    db,
    request(planPath, {
      requestId: crypto.randomUUID(),
      command: "Reminder: review notes",
      scope: "personal",
      dueAt: start.toISOString(),
    }),
    a,
    planPath,
  );
  expect(p?.status).toBe(201);
  const { plan } = await p!.json();
  expect(
    (await operations(db, request(decisionPath, { id: plan.id, approve: true }), a, decisionPath))
      ?.status,
  ).toBe(200);
  const when = new Date(start.getTime() + 1000);
  expect((await processWorkspace(db, a, when)).notices).toBe(1);
  expect((await processWorkspace(db, a, when)).notices).toBe(0);
  const snapshot = await (await call(a, "")).json();
  expect(snapshot.notifications).toHaveLength(1);
  expect(snapshot.notifications[0].title).toBe("review notes");
  expect(await db`SELECT id FROM workspace_notifications`).toHaveLength(0);
});
