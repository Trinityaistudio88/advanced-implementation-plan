import { SQL } from "bun";
import { expect, test } from "bun:test";
import { operations } from "./operations";
import { conversations } from "./conversations";
import { search } from "./search";
import { scoped } from "./gateway";
import { plugins } from "./plugins";
import { artifacts } from "./artifacts";
import { commissioningReport, settingChecks } from "./preflight";
import { priceFor } from "./budget";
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

test("persistent chat isolates tenants and scopes, uses stored history, rejects replays and deletes turns", async () => {
  const a = await fixture(),
    b = await fixture(),
    essential = await fixture("essential");
  const conversationId = crypto.randomUUID();
  const requestId = crypto.randomUUID();
  const path = "/v1/conversations/send";
  const input = { conversationId, requestId, scope: "personal", prompt: "Unique chat apple" };
  let calls = 0;
  const infer = async (_db: SQL, req: Request) => {
    calls++;
    const body = await req.json();
    expect(body.history).toHaveLength(calls - 1);
    return Response.json({ text: "Unique reply pear" });
  };
  const send = (who: typeof a, payload: object) =>
    conversations(db, request(path, payload), who, path, infer);
  expect((await send(a, input))?.status).toBe(200);
  expect((await send(a, input))?.status).toBe(409);
  expect((await send(b, { ...input, requestId: crypto.randomUUID() }))?.status).toBe(404);
  expect(
    (await send(a, { ...input, scope: "business", requestId: crypto.randomUUID() }))?.status,
  ).toBe(404);
  expect(
    (
      await send(essential, {
        ...input,
        conversationId: crypto.randomUUID(),
        scope: "business",
        requestId: crypto.randomUUID(),
      })
    )?.status,
  ).toBe(403);
  expect(
    (await send(a, { ...input, requestId: crypto.randomUUID(), prompt: "Another message" }))
      ?.status,
  ).toBe(200);
  expect(calls).toBe(2);
  const read = async (who: typeof a, scope: string) =>
    (await conversations(
      db,
      request("/v1/conversations?id=" + conversationId + "&scope=" + scope),
      who,
      "/v1/conversations",
    ))!;
  const saved = await read(a, "personal");
  expect((await saved.json()).conversation.turns).toHaveLength(2);
  expect((await read(b, "personal")).status).toBe(404);
  expect((await read(a, "business")).status).toBe(404);
  const lookup = async (who: typeof a, scope: string) =>
    (await search(db, request("/v1/search?q=pear&scope=" + scope), who, "/v1/search"))!;
  expect((await (await lookup(a, "personal")).json()).results).toHaveLength(1);
  expect((await (await lookup(a, "business")).json()).results).toHaveLength(0);
  expect((await (await lookup(b, "personal")).json()).results).toHaveLength(0);
  const remove = new Request("https://unit.test/v1/conversations", {
    method: "DELETE",
    body: JSON.stringify({ id: conversationId, scope: "personal" }),
  });
  expect((await conversations(db, remove, a, "/v1/conversations"))?.status).toBe(200);
  expect((await read(a, "personal")).status).toBe(404);
  expect((await (await lookup(a, "personal")).json()).results).toHaveLength(0);
});

test("concept-aware search ranks exact titles, finds Spanish artifact content, and isolates shared scope", async () => {
  const a = await fixture(),
    b = await fixture();
  const add = (who: typeof a, name: string, content: string) =>
    scoped(db, who, async (tx) => {
      const [r] =
        await tx`INSERT INTO artifacts(customer_id,workspace_id,name,mime) VALUES(${who.customer_id},${who.workspace_id},${name},'text/plain') RETURNING id`;
      await tx`INSERT INTO artifact_versions(artifact_id,customer_id,workspace_id,version,content,sha256,source) VALUES(${r.id},${who.customer_id},${who.workspace_id},1,${content},'fixture','fixture')`;
      return r.id;
    });
  const exact = await add(a, "Invoice customer", "Exact title");
  const related = await add(a, "Monthly notes", "La factura del cliente está lista.");
  const other = await add(b, "Other organization", "Invoice customer");
  const query = async (who: typeof a, scope: string) =>
    (await search(db, request("/v1/search", { q: "invoice customer", scope }), who, "/v1/search"))!;
  const result = await query(a, "workspace");
  expect(result.status).toBe(200);
  const { results } = await result.json();
  expect(results.map((r: { id: string }) => r.id)).toEqual([exact, related]);
  expect(results[0].match).toBe("exact");
  expect(results[1].match).toBe("related");
  expect((await (await query(a, "personal")).json()).results).toHaveLength(0);
  expect(
    (await (await query(b, "workspace")).json()).results.map((r: { id: string }) => r.id),
  ).toEqual([other]);
  await scoped(db, a, async (tx) => {
    await tx`UPDATE artifacts SET archived_at=now() WHERE id=${related}`;
  });
  expect((await (await query(a, "workspace")).json()).results).toHaveLength(1);
});

test("curated catalog requires ordinary manifest review and install never starts an action", async () => {
  const a = await fixture(),
    b = await fixture();
  const call = async (who: typeof a, path: string, body?: object) =>
    (await plugins(db, request(path, body), who, path))!;
  const catalog = await (await call(a, "/v1/plugins/catalog")).json();
  expect(catalog.packages).toHaveLength(5);
  const { manifest } = catalog.packages[0];
  expect((await call(a, "/v1/plugins", { manifest, permissions: [] })).status).toBe(409);
  const review = await (await call(a, "/v1/plugins/inspect", { manifest })).json();
  expect(review.execution).toBe("declarative_only");
  expect(
    (await call(b, "/v1/plugins", { manifest, permissions: [], reviewDigest: review.reviewDigest }))
      .status,
  ).toBe(409);
  // The fixture uses default unsigned trust; a restrictive operator policy still wins.
  expect(
    (await call(a, "/v1/plugins", { manifest, permissions: [], reviewDigest: review.reviewDigest }))
      .ok,
  ).toBe(true);
  const after = await (await call(a, "/v1/plugins/catalog")).json();
  expect(after.packages[0].installed).toBe(true);
  expect((await (await call(b, "/v1/plugins/catalog")).json()).packages[0].installed).toBe(false);
  await scoped(db, a, async (tx) => {
    expect(await tx`SELECT id FROM workflow_runs`).toHaveLength(0);
    expect(await tx`SELECT id FROM actions`).toHaveLength(0);
  });
});

test("commissioning report separates local readiness from live certification", () => {
  const failed = commissioningReport(
    [{ name: "schema", ok: false, required: true }],
    new Date("2027-01-01T00:00:00Z"),
  );
  expect(failed.readyForAuthorizedSmokeTests).toBe(false);
  const report = commissioningReport([
    { name: "schema", ok: true, required: true },
    { name: "push", ok: false, required: false },
  ]);
  expect(report.readyForAuthorizedSmokeTests).toBe(true);
  expect(report.liveProviderCallsVerified).toBe(false);
  expect(report.livePurchasesVerified).toBe(false);
  expect(report.physicalDevicesVerified).toBe(false);
});

test("artifact version preconditions isolate concurrent devices, preserve history, and prevent stale archives", async () => {
  const a = await fixture(),
    b = await fixture();
  const send = async (who: typeof a, path: string, body?: object) =>
    (await artifacts(db, request(path, body), who, path))!;
  const path = "/v1/artifacts";
  const first = await send(a, path, {
    name: "Cross-device plan",
    content: "one",
    project: "A",
    expected: { id: null, version: 0 },
  });
  expect(first.status).toBe(201);
  const { id, version } = await first.json();
  expect(version).toBe(1);
  expect(
    (
      await send(a, path, {
        name: "Cross-device plan",
        content: "duplicate",
        expected: { id: null, version: 0 },
      })
    ).status,
  ).toBe(409);
  expect((await send(b, path + "/" + id)).status).toBe(404);
  expect(
    (
      await send(a, path, {
        name: "Cross-device plan",
        content: "invalid",
        expected: { id, version: -1 },
      })
    ).status,
  ).toBe(400);
  const edit = (content: string) =>
    send(a, path, { name: "Cross-device plan", content, expected: { id, version: 1 } });
  const concurrent = await Promise.all([edit("phone edit"), edit("desktop edit")]);
  expect(concurrent.map((r) => r.status).sort()).toEqual([201, 409]);
  const latest = await (await send(a, path + "/" + id)).json();
  expect(latest.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
  expect(latest.versions[1].content).toBe("one");
  expect(
    (await send(a, path + "/" + id + "/archive", { expected: { id, version: 1 } })).status,
  ).toBe(409);
  const metadata = await send(a, path, {
    name: "Cross-device plan",
    content: latest.versions[0].content,
    project: "B",
    expected: { id, version: 2 },
  });
  expect(metadata.status).toBe(201);
  expect((await metadata.json()).version).toBe(3);
  expect(
    (await send(a, path + "/" + id + "/archive", { expected: { id, version: 3 } })).status,
  ).toBe(200);
  const archived = await (await send(a, path + "/" + id)).json();
  expect(archived.artifact.archived).toBe(true);
  expect(
    (
      await send(a, path, {
        name: "Cross-device plan",
        content: "resurrect",
        expected: { id, version: 3 },
      })
    ).status,
  ).toBe(409);
});

test("commissioning refuses missing model price coverage and never assumes unknown models are free", () => {
  const base = {
    TRINITY_INFERENCE_URL: "https://gateway.test.invalid/chat",
    TRINITY_INFERENCE_TOKEN: "fixture-only",
    TRINITY_INFERENCE_MODELS_JSON: JSON.stringify(["local-a", "local-b"]),
    TRINITY_BYOK_VAULT_KEY: "a".repeat(64),
    TRINITY_BYOK_MODELS_JSON: JSON.stringify({ openai: ["customer-model"] }),
  };
  const status = (prices: unknown) =>
    settingChecks({ ...base, TRINITY_MODEL_PRICES_JSON: JSON.stringify(prices) }).find(
      (c) => c.name === "model_prices_for_money_limits",
    );
  expect(status({ "local-a": { input: 1, output: 2 } })).toMatchObject({
    ok: false,
    required: true,
  });
  expect(
    status({
      "local-a": { input: 1, output: 2 },
      "local-b": { input: 0, output: 0 },
      "byok/openai/customer-model": { input: 1, output: 2 },
    }),
  ).toMatchObject({ ok: true, required: true });
  expect(priceFor("missing", "{}")).toBeNull();
  expect(priceFor("m", JSON.stringify({ m: { input: -1, output: 2 } }))).toBeNull();
  expect(priceFor("m", JSON.stringify({ m: { input: 0, output: 0 } }))).toEqual({
    input: 0,
    output: 0,
  });
  expect(
    settingChecks({ ...base, TRINITY_INFERENCE_URL: "http://gateway.test.invalid" }).find(
      (c) => c.name === "gateway_configuration",
    ),
  ).toMatchObject({ ok: false, required: true });
});
