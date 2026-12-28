import { expect, test } from "bun:test";
import { processWorkspace } from "./automation";
import { emailUnread } from "./escalation";
import { scoped } from "./gateway";
import { metrics, workerHealth } from "./health";
import { saveInboxPreferences } from "./inbox-preferences";
import { settingChecks } from "./preflight";
import { objectives } from "./objectives";
import { studio } from "./studio";
import { db, fixture, model, setupStudioEnvironment } from "./studio-testkit";

setupStudioEnvironment();

const prefs = {
  timezone: "UTC",
  quietStart: null,
  quietEnd: null,
  digestAt: null,
  emailAfterHours: 1,
};

test("an unread notice is emailed once, only after the chosen delay", async () => {
  const who = await fixture();
  await scoped(db, who, async (tx) => {
    await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body)
      VALUES(${who.customer_id},${who.workspace_id},'personal','t:1','Invoice due','private text')`;
  });
  const later = new Date(Date.now() + 2 * 3_600_000);
  const sent: string[][] = [];
  let works = false;
  const send = async (_email: string, titles: string[]) => (sent.push(titles), works);
  expect(await emailUnread(db, who, send, later)).toBe(0); // off by default
  await scoped(db, who, (tx) => saveInboxPreferences(tx, who, prefs));
  expect(await emailUnread(db, who, send)).toBe(0); // not old enough
  expect(await emailUnread(db, who, send, later)).toBe(0); // refused by the service: kept
  works = true;
  expect(await emailUnread(db, who, send, later)).toBe(1);
  expect(await emailUnread(db, who, send, later)).toBe(0);
  expect(sent).toEqual([["Invoice due"], ["Invoice due"]]);
});

test("an automation starts the chosen days before a deadline, once", async () => {
  const who = await fixture();
  const at = new Date();
  const deadline = new Date(at.getTime() + 3 * 86_400_000).toISOString().slice(0, 10);
  const workflow = await scoped(db, who, async (tx) => {
    const [w] =
      await tx`INSERT INTO workflows(customer_id,workspace_id,name,draft,active_version,enabled)
      VALUES(${who.customer_id},${who.workspace_id},'Prepare','{"nodes":[],"edges":[]}'::jsonb,1,true) RETURNING id`;
    await tx`INSERT INTO workflow_versions(workflow_id,customer_id,workspace_id,version,definition)
      VALUES(${w.id},${who.customer_id},${who.workspace_id},1,'{"nodes":[],"edges":[]}'::jsonb)`;
    return w.id as string;
  });
  const post = async (path: string, body: object) =>
    (await objectives(
      db,
      new Request("https://t" + path, { method: "POST", body: JSON.stringify(body) }),
      who,
      path,
    ))!;
  const made = await (
    await post("/v1/objectives", { title: "Launch", criteria: ["Shipped"], deadline })
  ).json();
  const link = `/v1/objectives/${made.id}/link`;
  expect((await post(link, { workflowId: workflow, daysBefore: 500 })).status).toBe(400);
  const runs = () =>
    scoped(db, who, async (tx) => {
      const [n] = await tx`SELECT count(*)::int AS n FROM workflow_runs`;
      return n.n as number;
    });
  await post(link, { workflowId: workflow, daysBefore: 1 });
  await processWorkspace(db, who, at);
  expect(await runs()).toBe(0); // three days out, one day asked
  await post(link, { workflowId: workflow, daysBefore: 7 });
  await processWorkspace(db, who, at);
  await processWorkspace(db, who, at);
  expect(await runs()).toBe(1);
});

test("a service that went quiet is reported, one never started is not", async () => {
  const who = await fixture();
  await db`INSERT INTO worker_heartbeats(name,seen_at) VALUES('action',now()-interval '1 hour')
    ON CONFLICT(name) DO UPDATE SET seen_at=excluded.seen_at`;
  await processWorkspace(db, who);
  await processWorkspace(db, who);
  const [n] = await scoped(
    db,
    who,
    (tx) =>
      tx`SELECT count(*)::int AS n FROM workspace_notifications WHERE source_key LIKE 'service:%:action'`,
  );
  expect(n.n).toBe(1);
  const meter = metrics();
  meter.record(200, 20);
  meter.record(503, 5);
  const text = meter.render(await workerHealth(db));
  expect(text).toContain('trinity_http_requests_total{status="5xx"} 1');
  expect(text).toContain('trinity_worker_alive{worker="action"} 0');
  // The app role cannot delete heartbeats; leave a live one for later tests.
  await db`UPDATE worker_heartbeats SET seen_at=now() WHERE name='action'`;
});

test("a manual run without a declared value is refused", async () => {
  const who = await fixture();
  const definition = {
    schema: 1,
    trigger: { type: "manual" },
    nodes: [{ id: "a", type: "notify", label: "A", config: { message: "hi" } }],
    edges: [],
    inputs: [{ name: "email", type: "text" }],
  };
  const call = async (path: string, body: object) =>
    (await studio(
      db,
      new Request("https://t" + path, { method: "POST", body: JSON.stringify(body) }),
      who,
      path,
      model,
    ))!;
  const made = await (await call("/v1/studio/workflows", { name: "Ask", definition })).json();
  expect((await call(`/v1/studio/workflows/${made.id}/publish`, {})).status).toBeLessThan(300);
  const run = (input: object) =>
    call(`/v1/studio/workflows/${made.id}/run`, { requestId: crypto.randomUUID(), input });
  const refused = await run({});
  expect(refused.status).toBe(400);
  expect((await refused.json()).missing).toEqual(["email"]);
  expect((await run({ email: "a@b.co" })).status).toBe(201);
});

test("preflight reports missing settings without their values", () => {
  const checks = settingChecks({
    PUBLIC_APP_URL: "http://plain",
    TRINITY_BYOK_VAULT_KEY: "a".repeat(64),
  });
  const state = Object.fromEntries(checks.map((c) => [c.name, c.ok]));
  expect(state["app_address"]).toBe(false);
  expect(state["secret_vault"]).toBe(true);
  expect(JSON.stringify(checks)).not.toContain("aaaa");
});
