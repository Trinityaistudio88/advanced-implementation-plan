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
  const activity = await automation(
    db,
    request("/v1/automation/activity?scope=business"),
    a,
    "/v1/automation/activity",
  );
  expect((await activity!.json()).runs.map((r: { title: string }) => r.title)).toEqual([
    "Operations briefing",
  ]);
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

test("scoped inbox honors held notices, license, pause and tenant identity on list, count and bulk read", async () => {
  const a = await fixture(),
    b = await fixture(),
    essential = await fixture("essential");
  const now = new Date();
  const time = (offset: number) =>
    new Date(now.getTime() + offset * 60000).toISOString().slice(11, 16);
  expect(
    (
      await call(a, "/preferences", {
        timezone: "UTC",
        quietStart: time(-60),
        quietEnd: time(60),
        digestAt: null,
        emailAfterHours: 0,
      })
    ).status,
  ).toBe(200);
  const seed = async (
    who: Awaited<ReturnType<typeof fixture>>,
    scope: string,
    title: string,
    held: boolean,
  ) => {
    return db.begin(async (tx) => {
      await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
      const [n] =
        await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body,created_at)
        VALUES(${who.customer_id},${who.workspace_id},${scope},${crypto.randomUUID()},${title},'Test',${new Date(now.getTime() - (held ? 0 : 120 * 60000)).toISOString()})
        RETURNING id`;
      return n.id as string;
    });
  };
  const personal = await seed(a, "personal", "Released personal", false);
  const held = await seed(a, "personal", "Held personal", true);
  const business = await seed(a, "business", "Released business", false);
  await seed(b, "personal", "Other account", false);
  const get = async (who: Awaited<ReturnType<typeof fixture>>, subpath: string, scope: string) =>
    (await automation(
      db,
      request("/v1/automation/" + subpath + "?scope=" + scope),
      who,
      "/v1/automation/" + subpath,
    ))!;
  const snapshot = await (await get(a, "inbox", "personal")).json();
  expect(snapshot.notifications.map((n: { id: string }) => n.id)).toEqual([personal]);
  expect(snapshot.unread).toBe(1);
  expect(snapshot.held).toBe(1);
  expect((await (await get(a, "inbox/count", "business")).json()).unread).toBe(1);
  expect((await get(essential, "inbox", "business")).status).toBe(403);
  expect((await get(a, "inbox", "all")).status).toBe(400);
  expect((await call(b, "/inbox/read", { scope: "personal", id: personal })).status).toBe(404);
  expect((await call(a, "/inbox/read", { scope: "personal", id: business })).status).toBe(404);
  expect((await call(a, "/inbox/read", { scope: "personal", id: held })).status).toBe(404);
  expect((await (await call(a, "/inbox/read-all", { scope: "personal" })).json()).marked).toBe(1);
  expect((await (await call(a, "/inbox/read-all", { scope: "personal" })).json()).marked).toBe(0);
  expect((await (await get(a, "inbox/count", "personal")).json()).unread).toBe(0);
  expect((await (await get(a, "inbox/count", "business")).json()).unread).toBe(1);
  expect((await (await get(b, "inbox/count", "personal")).json()).unread).toBe(1);
  expect(
    (
      await call(a, "/preferences", {
        timezone: "UTC",
        quietStart: null,
        quietEnd: null,
        digestAt: null,
        emailAfterHours: 0,
      })
    ).status,
  ).toBe(200);
  expect((await (await get(a, "inbox/count", "personal")).json()).unread).toBe(1);
  await db`UPDATE workspaces SET paused=true WHERE id=${a.workspace_id}`;
  expect((await get(a, "inbox", "personal")).status).toBe(403);
  expect((await call(a, "/inbox/read-all", { scope: "personal" })).status).toBe(403);
});
test("scoped history returns only owned plans and actual completed items", async () => {
  const a = await fixture(),
    b = await fixture();
  const plan = async (who: Awaited<ReturnType<typeof fixture>>, scope: string, title: string) => {
    const p = await operations(
      db,
      request("/v1/operations/plan", {
        requestId: crypto.randomUUID(),
        command: "Task: " + title,
        scope,
      }),
      who,
      "/v1/operations/plan",
    );
    const { plan } = await p!.json();
    const item = await operations(
      db,
      request("/v1/operations/decision", { id: plan.id, approve: true }),
      who,
      "/v1/operations/decision",
    );
    return (await item!.json()).itemId;
  };
  const item = await plan(a, "personal", "Personal plan");
  await plan(a, "business", "Business plan");
  await plan(b, "personal", "Other plan");
  const done = await operations(
    db,
    request("/v1/operations/complete", { id: item }),
    a,
    "/v1/operations/complete",
  );
  expect(done?.status).toBe(200);
  const activity = await automation(
    db,
    request("/v1/automation/activity?scope=personal"),
    a,
    "/v1/automation/activity",
  );
  const data = await activity!.json();
  expect(data.plans.map((p: { title: string }) => p.title)).toEqual(["Personal plan"]);
  expect(data.completed.map((p: { title: string }) => p.title)).toEqual(["Personal plan"]);
  expect(data.runs).toHaveLength(0);
});

test("approved personal daily briefing runs once with scoped priorities and rejects duplicate subscriptions", async () => {
  const a = await fixture(),
    b = await fixture(),
    start = new Date(Date.now() + 3600000);
  const plan = async (who: typeof a, scope: string, title: string) => {
    const res = await operations(
      db,
      request("/v1/operations/plan", {
        requestId: crypto.randomUUID(),
        command: "Task: " + title,
        scope,
      }),
      who,
      "/v1/operations/plan",
    );
    expect(res!.status).toBe(201);
  };
  await plan(a, "personal", "Personal review");
  await plan(a, "business", "Business secret");
  await plan(b, "personal", "Foreign secret");
  const payload = {
    requestId: crypto.randomUUID(),
    template: "daily_brief",
    title: "Daily personal briefing",
    scope: "personal",
    cadenceHours: 24,
    startAt: start.toISOString(),
    uniquePersonalBrief: true,
    approved: true,
  };
  expect((await call(a, "/create", { ...payload, approved: false })).status).toBe(400);
  const first = await call(a, "/create", payload);
  expect(first.status).toBe(201);
  expect((await call(a, "/create", { ...payload, requestId: crypto.randomUUID() })).status).toBe(
    409,
  );
  const results = await Promise.all([
    processWorkspace(db, a, start),
    processWorkspace(db, a, start),
  ]);
  expect(results.reduce((n, r) => n + r.runs, 0)).toBe(1);
  const data = await (await call(a, "")).json();
  const notice = data.notifications.find((n: { title: string }) => n.title === payload.title);
  expect(notice.body).toContain("Pending approval: Personal review");
  expect(notice.body).not.toContain("Business secret");
  expect(notice.body).not.toContain("Foreign secret");
  const { id } = await first.json();
  expect((await call(a, "/cancel", { id })).status).toBe(200);
  expect((await processWorkspace(db, a, new Date(start.getTime() + 86400000))).runs).toBe(0);
});
