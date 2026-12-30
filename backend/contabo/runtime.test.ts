import { SQL } from "bun";
import { expect, test } from "bun:test";
import { operations } from "./operations";
import { inferencePorts, intelligence } from "./intelligence";
import { routeIntelligence } from "../../src/server/intelligence-router.server";
import type { RoutableModel } from "../../src/domain/intelligence-router";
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
const op = async (who: Awaited<ReturnType<typeof fixture>>, suffix: string, body?: object) => {
  const path = "/v1/operations" + suffix;
  return (await operations(db, request(path, body), who, path))!;
};
test("approval is durable and tenant isolated, replay cannot duplicate an item, paused workspace cannot execute", async () => {
  const a = await fixture(),
    b = await fixture(),
    essential = await fixture("essential");
  const requestId = crypto.randomUUID();
  const payload = { requestId, command: "Task: reconcile invoice", scope: "business" };
  const p = await op(a, "/plan", payload);
  expect(p.status).toBe(201);
  const { plan } = await p.json();
  expect((await (await op(a, "")).json()).items).toHaveLength(0);
  expect((await op(a, "/plan", payload)).status).toBe(409);
  expect(
    (await op(essential, "/plan", { ...payload, requestId: crypto.randomUUID() })).status,
  ).toBe(403);
  expect((await op(b, "/decision", { id: plan.id, approve: true })).status).toBe(404);
  expect((await op(a, "/decision", { id: plan.id, approve: true })).status).toBe(200);
  expect((await op(a, "/decision", { id: plan.id, approve: true })).status).toBe(409);
  expect((await (await op(a, "")).json()).items).toHaveLength(1);
  expect((await (await op(b, "")).json()).items).toHaveLength(0);
  expect((await op(a, "/feedback", { planId: plan.id, rating: 5 })).status).toBe(201);
  await db`UPDATE workspaces SET paused=true WHERE id=${a.workspace_id}`;
  expect((await op(a, "/plan", { ...payload, requestId: crypto.randomUUID() })).status).toBe(403);
});
test("inference enforces concurrent request idempotency and cap; refuses other customer and paid model", async () => {
  const a = await fixture(),
    b = await fixture();
  const model: RoutableModel = {
    id: "local",
    connectionId: "local",
    mode: "self_hosted",
    tasks: ["chat"],
    healthy: true,
    enabled: true,
    inputWeight: 1000,
    outputWeight: 1000,
    cacheWeight: 1000,
  };
  const id = {
    customerId: a.customer_id,
    workspaceId: a.workspace_id,
    requestId: crypto.randomUUID(),
  };
  let calls = 0;
  const ports = inferencePorts(db, a, 1, async () => {
    calls++;
    return { text: "test", usage: { input: 2, output: 3, cachedInput: 0 } };
  });
  expect(await ports.reserve({ ...id, customerId: b.customer_id }, model, 100)).toBeNull();
  expect(await ports.reserve(id, { ...model, mode: "managed" }, 100)).toBeNull();
  const settle = ports.settle;
  ports.settle = async (...args) => {
    try {
      await settle(...args);
    } catch (error) {
      console.error("test settlement failed", error);
      throw error;
    }
  };
  const run = () =>
    routeIntelligence(
      ports,
      id,
      { tier: "pro", active: true, authorizedConnections: ["local"], managedBalance: 0 },
      {
        task: "chat",
        preferredModel: "local",
        allowFallback: false,
        maxInputTokens: 10,
        maxOutputTokens: 10,
      },
      [model],
      "test",
    );
  const result = await Promise.all([run(), run()]);
  console.info(
    "concurrent inference result",
    result.map((x) => (x.ok ? "ok" : x.code)),
    "provider calls",
    calls,
  );
  expect(result.filter((x) => x.ok)).toHaveLength(1);
  expect(calls).toBe(1);
  expect(await ports.reserve({ ...id, requestId: crypto.randomUUID() }, model, 100)).toBeNull();
  expect(await db`SELECT id FROM inference_runs`).toHaveLength(0);
});
test("document context validation fails before any provider call", async () => {
  const who = await fixture();
  const path = "/v1/intelligence/chat";
  const payload = {
    requestId: crypto.randomUUID(),
    prompt: "Summarize the document",
    modelId: "unknown-test-model",
  };
  const invalid = await intelligence(
    db,
    request(path, { ...payload, documentText: "a".repeat(8001) }),
    who,
    path,
  );
  expect(invalid?.status).toBe(400);
  expect((await invalid!.json()).code).toBe("invalid_document");
  const valid = await intelligence(
    db,
    request(path, { ...payload, documentText: "plain text" }),
    who,
    path,
  );
  expect(valid?.status).toBe(403);
  expect((await valid!.json()).code).toBe("model_not_authorized");
});

test("live scoped board updates durable items without changing approved plans or crossing tenants", async () => {
  const a = await fixture(),
    b = await fixture();
  const add = async (command: string, scope: string, dueAt: string | null) => {
    const planResponse = await op(a, "/plan", {
      requestId: crypto.randomUUID(),
      command,
      scope,
      dueAt,
    });
    expect(planResponse.status).toBe(201);
    const { plan } = await planResponse.json();
    const decision = await op(a, "/decision", { id: plan.id, approve: true });
    expect(decision.status).toBe(200);
    return { planId: plan.id, itemId: (await decision.json()).itemId };
  };
  const personal = await add("Task: Original title", "personal", null);
  const business = await add("Reminder: Business deadline", "business", "2027-01-01T08:00:00Z");
  const list = async (scope: string) => {
    const response = await operations(
      db,
      request("/v1/operations?scope=" + scope),
      a,
      "/v1/operations",
    );
    expect(response?.status).toBe(200);
    return await response!.json();
  };
  expect((await list("personal")).items.map((item: { id: string }) => item.id)).toEqual([
    personal.itemId,
  ]);
  expect((await list("business")).items.map((item: { id: string }) => item.id)).toEqual([
    business.itemId,
  ]);
  const patch = {
    id: personal.itemId,
    scope: "personal",
    title: "Edited title",
    dueAt: "2027-02-01T08:00:00Z",
    completed: true,
  };
  expect((await op(b, "/update", patch)).status).toBe(404);
  expect((await op(a, "/update", { ...patch, scope: "business" })).status).toBe(404);
  const edited = await op(a, "/update", patch);
  expect(edited.status).toBe(200);
  expect((await edited.json()).item.completed_at).not.toBeNull();
  const snapshot = await list("personal");
  expect(snapshot.items[0].title).toBe("Edited title");
  expect(new Date(snapshot.items[0].due_at).toISOString()).toBe("2027-02-01T08:00:00.000Z");
  expect(snapshot.plans[0].title).toBe("Original title");
  expect(
    (
      await op(a, "/update", {
        id: personal.itemId,
        scope: "personal",
        dueAt: null,
        completed: false,
      })
    ).status,
  ).toBe(200);
  expect((await list("personal")).items[0].completed_at).toBeNull();
  expect((await list("personal")).items[0].due_at).toBeNull();
  expect(
    (await op(a, "/update", { id: business.itemId, scope: "business", dueAt: null })).status,
  ).toBe(400);
  await db`UPDATE workspaces SET paused=true WHERE id=${a.workspace_id}`;
  expect((await op(a, "/update", patch)).status).toBe(403);
  await db`UPDATE workspaces SET paused=false,tier='essential' WHERE id=${a.workspace_id}`;
  expect(
    (await op(a, "/update", { id: business.itemId, scope: "business", completed: true })).status,
  ).toBe(403);
});
