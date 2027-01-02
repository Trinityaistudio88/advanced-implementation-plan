import { ownerProfile, profileRoute } from "./owner-profile";
import { assistantSkills, ownSkills } from "./assistant-skills";
import { selectedDocumentPassage } from "./document-knowledge";
import { companion, companionClient, scrubCompanion } from "./companion";
import { knowledge } from "./knowledge";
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
  const replayed = { ...input, conversationId: crypto.randomUUID() };
  expect((await send(a, replayed))?.status).toBe(409);
  const listed = (await conversations(db, request("/v1/conversations"), a, "/v1/conversations"))!;
  expect((await listed.json()).conversations).toHaveLength(1);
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

test("paired companion uses one-time codes, rotates credentials, isolates tenants and requires local consent", async () => {
  const a = await fixture(),
    b = await fixture();
  const [session] =
    await db`INSERT INTO sessions(hash,customer_id,expires_at) VALUES(${crypto.randomUUID().replaceAll("-", "").repeat(2)},${a.customer_id},now()+interval '1 hour') RETURNING id`;
  const owner = { ...a, session_id: session.id };
  const control = async (who: typeof a, suffix: string, body?: object) =>
    (await companion(
      db,
      request("/v1/companion/owner" + suffix, body),
      who,
      "/v1/companion/owner" + suffix,
    ))!;
  const client = async (suffix: string, body: object) =>
    (await companionClient(
      db,
      request("/v1/companion/client/" + suffix, body),
      "/v1/companion/client/" + suffix,
    ))!;
  expect((await control(owner, "/pair", { label: "Laptop" })).status).toBe(400);
  const created = await control(owner, "/pair", { label: "Laptop", consent: true });
  expect(created.status).toBe(201);
  const { pairingCode } = await created.json();
  expect((await client("pair", { credential: pairingCode, platform: "desktop" })).status).toBe(400);
  const paired = await client("pair", {
    credential: pairingCode,
    platform: "desktop",
    consent: true,
  });
  expect(paired.status).toBe(200);
  const { credential } = await paired.json();
  expect(
    (await client("pair", { credential: pairingCode, platform: "desktop", consent: true })).status,
  ).toBe(401);
  expect((await client("poll", { credential: pairingCode })).status).toBe(401);
  const roster = await (await control(owner, "")).json(),
    deviceId = roster.devices[0].id;
  expect(JSON.stringify(roster)).not.toContain(credential);
  expect((await (await control(b, "")).json()).devices).toHaveLength(0);
  const payload = {
    deviceId,
    kind: "link",
    payload: "https://example.test/path",
    consent: true,
    requestId: crypto.randomUUID(),
  };
  expect((await control(b, "/send", payload)).status).toBe(404);
  expect(
    (await control(owner, "/send", { ...payload, payload: "javascript:alert(1)" })).status,
  ).toBe(400);
  const queued = await control(owner, "/send", payload);
  expect(queued.status).toBe(201);
  expect((await control(owner, "/send", payload)).status).toBe(409);
  const { id } = await queued.json();
  expect((await (await client("poll", { credential })).json()).requests[0].id).toBe(id);
  expect((await client("decide", { credential, id })).status).toBe(400);
  expect((await client("decide", { credential, id, accept: true })).status).toBe(200);
  expect((await client("decide", { credential, id, accept: true })).status).toBe(409);
  await scoped(db, a, async (tx) => {
    const rows =
      await tx`SELECT title,body,scope FROM workspace_notifications WHERE source_key=${"companion:decision:" + id}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Device request accepted");
    expect(rows[0].scope).toBe("personal");
    expect(rows[0].body).not.toContain(payload.payload);
    expect(rows[0].body).not.toContain(credential);
  });
  await scoped(db, b, async (tx) => {
    const rows =
      await tx`SELECT id FROM workspace_notifications WHERE source_key=${"companion:decision:" + id}`;
    expect(rows).toHaveLength(0);
  });
  const declined = await control(owner, "/send", {
    ...payload,
    requestId: crypto.randomUUID(),
  });
  const declinedId = (await declined.json()).id;
  expect((await client("decide", { credential, id: declinedId, accept: false })).status).toBe(200);
  await scoped(db, a, async (tx) => {
    const [notice] =
      await tx`SELECT title FROM workspace_notifications WHERE source_key=${"companion:decision:" + declinedId}`;
    expect(notice.title).toBe("Device request declined");
  });
  await db`UPDATE workspaces SET paused=true WHERE id=${a.workspace_id}`;
  expect((await client("poll", { credential })).status).toBe(403);
  expect((await control(owner, "/revoke", { id: deviceId })).status).toBe(200);
  await db`UPDATE workspaces SET paused=false WHERE id=${a.workspace_id}`;
  expect((await client("poll", { credential })).status).toBe(401);
});
test("companion credentials expire, owner session revocation stops pairing and pending requests cannot be accepted twice", async () => {
  const a = await fixture();
  const [session] =
    await db`INSERT INTO sessions(hash,customer_id,expires_at) VALUES(${crypto.randomUUID().replaceAll("-", "").repeat(2)},${a.customer_id},now()+interval '1 hour') RETURNING id`;
  const owner = { ...a, session_id: session.id };
  const pair = async () => {
    const path = "/v1/companion/owner/pair";
    return (await companion(db, request(path, { label: "Phone", consent: true }), owner, path))!;
  };
  const { pairingCode } = await (await pair()).json();
  const firstId = pairingCode.split(".")[2];
  await scoped(db, a, async (tx) => {
    await tx`UPDATE companion_devices SET expires_at=now()-interval '1 minute' WHERE id=${firstId}`;
  });
  const path = "/v1/companion/client/pair";
  expect(
    (
      await companionClient(
        db,
        request(path, { credential: pairingCode, consent: true, platform: "mobile-web" }),
        path,
      )
    )?.status,
  ).toBe(401);
  const { pairingCode: next } = await (await pair()).json();
  await db`UPDATE sessions SET revoked_at=now() WHERE id=${session.id}`;
  expect(
    (
      await companionClient(
        db,
        request(path, { credential: next, consent: true, platform: "mobile-web" }),
        path,
      )
    )?.status,
  ).toBe(401);
});
test("emergency stop and device disconnect revoke credentials without crossing workspaces", async () => {
  const a = await fixture(),
    b = await fixture();
  const session = async (who: typeof a) => {
    const [s] = await db`INSERT INTO sessions(hash,customer_id,expires_at)
      VALUES(${crypto.randomUUID().replaceAll("-", "").repeat(2)},${who.customer_id},now()+interval '1 hour') RETURNING id`;
    return { ...who, session_id: s.id };
  };
  const owner = await session(a),
    foreign = await session(b);
  const control = async (who: typeof owner, suffix: string, body?: object) => {
    const path = "/v1/companion/owner" + suffix;
    return (await companion(db, request(path, body), who, path))!;
  };
  const client = async (suffix: string, body: object) => {
    const path = "/v1/companion/client/" + suffix;
    return (await companionClient(db, request(path, body), path))!;
  };
  const pair = async (who: typeof owner) => {
    const { pairingCode } = await (
      await control(who, "/pair", { label: "Device", consent: true })
    ).json();
    const { credential } = await (
      await client("pair", { credential: pairingCode, platform: "desktop", consent: true })
    ).json();
    return { credential, deviceId: pairingCode.split(".")[2] };
  };
  const first = await pair(owner),
    second = await pair(owner),
    other = await pair(foreign);
  const { pairingCode } = await (
    await control(owner, "/pair", { label: "Unpaired", consent: true })
  ).json();
  for (const device of [first, second]) {
    expect(
      (
        await control(owner, "/send", {
          deviceId: device.deviceId,
          kind: "note",
          payload: "private note",
          consent: true,
          requestId: crypto.randomUUID(),
        })
      ).status,
    ).toBe(201);
  }
  expect((await control(owner, "/emergency-stop", {})).status).toBe(400);
  expect((await client("disconnect", { credential: first.credential })).status).toBe(200);
  expect((await client("poll", { credential: first.credential })).status).toBe(401);
  await db`UPDATE workspaces SET paused=true WHERE id=${a.workspace_id}`;
  const stopped = await control(owner, "/emergency-stop", { confirm: true });
  expect(stopped.status).toBe(200);
  expect(await stopped.json()).toMatchObject({ revoked: 2, cancelled: 1 });
  expect(await (await control(owner, "/emergency-stop", { confirm: true })).json()).toMatchObject({
    revoked: 0,
    cancelled: 0,
  });
  await db`UPDATE workspaces SET paused=false WHERE id=${a.workspace_id}`;
  expect((await client("poll", { credential: second.credential })).status).toBe(401);
  expect(
    (await client("pair", { credential: pairingCode, platform: "desktop", consent: true })).status,
  ).toBe(401);
  expect((await client("poll", { credential: other.credential })).status).toBe(200);
  await scoped(db, a, async (tx) => {
    const rows = await tx`SELECT status,payload FROM companion_requests`;
    expect(rows).toHaveLength(2);
    expect(
      rows.every(
        (r: { status: string; payload: string }) =>
          r.status === "cancelled" && r.payload === "[redacted]",
      ),
    ).toBe(true);
  });
});

test("personal knowledge graph retrieves bilingual evidence and consented neighbors, isolates private and foreign memory, cascades deletions", async () => {
  const a = await fixture(),
    b = await fixture(),
    basic = await fixture("essential");
  const note = async (who: typeof a, content: string, sensitive = false) =>
    scoped(db, who, async (tx) => {
      const [r] =
        await tx`INSERT INTO memory_records(customer_id,workspace_id,content,consent,sensitive) VALUES(${who.customer_id},${who.workspace_id},${content},true,${sensitive}) RETURNING id`;
      return r.id as string;
    });
  const invoice = await note(a, "Factura de oficina"),
    neighbor = await note(a, "Office preferences"),
    hidden = await note(a, "Factura sensitive", true),
    foreign = await note(b, "Factura foreign");
  const api = async (who: typeof a, suffix: string, body?: object) =>
    (await knowledge(db, request("/v1/knowledge" + suffix, body), who, "/v1/knowledge" + suffix))!;
  expect((await api(basic, "")).status).toBe(403);
  const link = (targetId: string) =>
    api(a, "/link", { sourceId: invoice, targetId, relation: "supports", consent: true });
  expect((await link(hidden)).status).toBe(409);
  expect((await link(foreign)).status).toBe(409);
  expect((await link(neighbor)).status).toBe(201);
  expect((await link(neighbor)).status).toBe(409);
  const { results } = await (await api(a, "/retrieve", { q: "invoice" })).json();
  expect(results.map((r: { id: string }) => r.id)).toEqual([invoice, neighbor]);
  expect(results[1].match).toBe("relationship");
  expect(results[1].via).toBe(invoice);
  expect((await (await api(b, "")).json()).edges).toHaveLength(0);
  await scoped(db, a, async (tx) => {
    await tx`DELETE FROM memory_records WHERE id=${neighbor}`;
  });
  expect((await (await api(a, "")).json()).edges).toHaveLength(0);
  const task = await op(a, "/plan", {
    requestId: crypto.randomUUID(),
    command: "Task: review personal invoice",
    scope: "personal",
    dueAt: new Date(Date.now() + 3600000).toISOString(),
  });
  const { plan } = await task.json();
  expect(
    (await (await api(a, "/brief")).json()).approvals.map((r: { id: string }) => r.id),
  ).toContain(plan.id);
  await op(a, "/decision", { id: plan.id, approve: true });
  expect((await (await api(a, "/brief")).json()).due).toHaveLength(1);
  expect((await (await api(b, "/brief")).json()).due).toHaveLength(0);
  await db`UPDATE workspaces SET paused=true WHERE id=${a.workspace_id}`;
  expect((await api(a, "/retrieve", { q: "invoice" })).status).toBe(403);
});

test("visual companion enforces local image consent, device binding, single-use receipt and retention", async () => {
  const a = await fixture(),
    b = await fixture();
  const [session] =
    await db`INSERT INTO sessions(hash,customer_id,expires_at) VALUES(${crypto.randomUUID().replaceAll("-", "").repeat(2)},${a.customer_id},now()+interval '1 hour') RETURNING id`;
  const owner = { ...a, session_id: session.id };
  const control = async (who: typeof a, suffix: string, body?: object) =>
    (await companion(
      db,
      request("/v1/companion/owner" + suffix, body),
      who,
      "/v1/companion/owner" + suffix,
    ))!;
  const client = async (suffix: string, body: object) =>
    (await companionClient(
      db,
      request("/v1/companion/client/" + suffix, body),
      "/v1/companion/client/" + suffix,
    ))!;
  const pair = async (platform: string) => {
    const { pairingCode } = await (
      await control(owner, "/pair", { label: platform, consent: true })
    ).json();
    const { credential } = await (
      await client("pair", { credential: pairingCode, platform, consent: true })
    ).json();
    return { credential, deviceId: pairingCode.split(".")[2] };
  };
  const phone = await pair("mobile-web"),
    other = await pair("desktop-web"),
    cli = await pair("desktop"),
    android = await pair("android-native"),
    ios = await pair("ios-native");
  const queue = async (deviceId: string) =>
    control(owner, "/send", {
      deviceId,
      kind: "visual",
      payload: "Review a screenshot",
      consent: true,
      requestId: crypto.randomUUID(),
    });
  expect((await queue(cli.deviceId)).status).toBe(403);
  expect((await queue(android.deviceId)).status).toBe(403);
  expect((await queue(ios.deviceId)).status).toBe(403);
  for (const device of [android, ios]) {
    const sent = await control(owner, "/send", {
      deviceId: device.deviceId,
      kind: "note",
      payload: "Native handoff",
      consent: true,
      requestId: crypto.randomUUID(),
    });
    expect(sent.status).toBe(201);
    const { id } = await sent.json();
    const polled = await client("poll", { credential: device.credential });
    expect((await polled.json()).requests).toHaveLength(1);
    const accepted = await client("decide", { credential: device.credential, id, accept: true });
    expect((await accepted.json()).request.payload).toBe("Native handoff");
  }
  const { id } = await (await queue(phone.deviceId)).json();
  const image = {
    mediaType: "image/jpeg",
    data: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDxuiiitjI//9k=",
  };
  expect(
    (
      await client("decide", {
        credential: other.credential,
        id,
        accept: true,
        visualConsent: true,
        image,
      })
    ).status,
  ).toBe(409);
  expect(
    (await client("decide", { credential: phone.credential, id, accept: true, image })).status,
  ).toBe(400);
  expect(
    (
      await client("decide", {
        credential: phone.credential,
        id,
        accept: true,
        visualConsent: true,
        image: { mediaType: "image/jpeg", data: "invalid" },
      })
    ).status,
  ).toBe(400);
  const share = async (requestId: string) =>
    client("decide", {
      credential: phone.credential,
      id: requestId,
      accept: true,
      visualConsent: true,
      image,
    });
  expect((await share(id)).status).toBe(200);
  expect((await share(id)).status).toBe(409);
  await scoped(db, a, async (tx) => {
    const rows =
      await tx`SELECT title,body FROM workspace_notifications WHERE source_key=${"companion:decision:" + id}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Device request accepted");
    expect(rows[0].body).not.toContain(image.data);
  });
  const list = await (await control(owner, "")).json();
  expect(list.requests.find((r: { id: string }) => r.id === id).image_available).toBe(true);
  expect(JSON.stringify(list)).not.toContain(image.data);
  expect((await control(b, "/visual", { id, consent: true })).status).toBe(404);
  expect((await control(owner, "/visual", { id })).status).toBe(404);
  expect((await (await control(owner, "/visual", { id, consent: true })).json()).image).toEqual(
    image,
  );
  expect((await control(owner, "/visual", { id, consent: true })).status).toBe(404);
  const { id: expired } = await (await queue(phone.deviceId)).json();
  expect((await share(expired)).status).toBe(200);
  await scoped(db, a, async (tx) => {
    await tx`UPDATE companion_requests SET image_expires_at=now()-interval '1 minute' WHERE id=${expired}`;
    await scrubCompanion(tx);
    const [r] = await tx`SELECT image_data,payload FROM companion_requests WHERE id=${expired}`;
    expect(r.image_data).toBeNull();
    expect(r.payload).toBe("[redacted]");
  });
  const { id: revoked } = await (await queue(phone.deviceId)).json();
  expect((await share(revoked)).status).toBe(200);
  expect((await control(owner, "/revoke", { id: phone.deviceId })).status).toBe(200);
  expect((await control(owner, "/visual", { id: revoked, consent: true })).status).toBe(404);
});
test("knowledge suggestions identify duplicates and bilingual relations without changing memory or exposing private notes", async () => {
  const a = await fixture(),
    b = await fixture();
  const note = async (who: typeof a, content: string, sensitive = false) =>
    scoped(db, who, async (tx) => {
      const [r] =
        await tx`INSERT INTO memory_records(customer_id,workspace_id,content,consent,sensitive) VALUES(${who.customer_id},${who.workspace_id},${content},true,${sensitive}) RETURNING id`;
      return r.id as string;
    });
  const source = await note(a, "Invoice"),
    dupe = await note(a, " invoice "),
    related = await note(a, "Factura del mes"),
    hidden = await note(a, "Invoice private", true),
    foreign = await note(b, "Invoice foreign");
  const suggest = async (who: typeof a, sourceId: string) =>
    (await knowledge(
      db,
      request("/v1/knowledge/suggest", { sourceId }),
      who,
      "/v1/knowledge/suggest",
    ))!;
  expect((await suggest(b, source)).status).toBe(404);
  const { results } = await (await suggest(a, source)).json();
  expect(results.map((r: { id: string }) => r.id)).toEqual([dupe, related]);
  expect(results[0].reason).toBe("duplicate");
  expect(results.map((r: { id: string }) => r.id)).not.toContain(hidden);
  expect(results.map((r: { id: string }) => r.id)).not.toContain(foreign);
  await scoped(db, a, async (tx) => {
    const [r] = await tx`SELECT count(*)::int AS n FROM knowledge_relations`;
    expect(r.n).toBe(0);
  });
});

test("document passage retrieval searches beyond first page, cites exact version, and denies stale or foreign selections", async () => {
  const a = await fixture(),
    b = await fixture(),
    basic = await fixture("essential");
  const path = "/v1/artifacts";
  const save = async (who: typeof a, body: object) =>
    (await artifacts(db, request(path, body), who, path))!;
  const result = await save(a, {
    name: "Quarterly notes",
    project: "Finance",
    mime: "text/markdown",
    content: "Unrelated material. ".repeat(160) + "Factura aprobada para diciembre.",
  });
  expect(result.status).toBe(201);
  const { id, version } = await result.json();
  await save(b, { name: "Foreign", content: "Invoice confidential" });
  const retrieve = async (who: typeof a, q: string) =>
    (await knowledge(
      db,
      request("/v1/knowledge/documents", { q }),
      who,
      "/v1/knowledge/documents",
    ))!;
  expect((await retrieve(basic, "invoice")).status).toBe(403);
  const { results } = await (await retrieve(a, "invoice")).json();
  expect(results.length).toBeGreaterThan(0);
  expect(results.every((r: { id: string }) => r.id === id)).toBe(true);
  const found = results.find((r: { excerpt: string }) => r.excerpt.includes("Factura aprobada"));
  expect(found.start).toBeGreaterThan(1);
  expect(found.version).toBe(version);
  const ref = { artifactId: id, version, start: found.start, consent: true };
  expect(await selectedDocumentPassage(db, a, ref)).toMatchObject({
    id,
    version,
    excerpt: found.excerpt,
    start: found.start,
  });
  expect(await selectedDocumentPassage(db, b, ref)).toBeNull();
  expect(await selectedDocumentPassage(db, a, { ...ref, consent: false })).toBeNull();
  expect(await selectedDocumentPassage(db, a, { ...ref, start: ref.start + 1 })).toBeNull();
  expect(
    (
      await save(a, {
        name: "Quarterly notes",
        content: "New invoice version",
        expected: { id, version },
      })
    ).status,
  ).toBe(201);
  expect(await selectedDocumentPassage(db, a, ref)).toBeNull();
  const stale = await intelligence(
    db,
    request("/v1/intelligence/chat", {
      requestId: crypto.randomUUID(),
      prompt: "Read this",
      documentRef: ref,
    }),
    a,
    "/v1/intelligence/chat",
  );
  expect(stale?.status).toBe(409);
  const latest = { artifactId: id, version: version + 1, start: 1, consent: true };
  expect(await selectedDocumentPassage(db, a, latest)).toMatchObject({
    excerpt: "New invoice version",
  });
  expect(
    (
      await artifacts(
        db,
        request(path + "/" + id + "/archive", { expected: { id, version: version + 1 } }),
        a,
        path + "/" + id + "/archive",
      )
    )?.status,
  ).toBe(200);
  expect(await selectedDocumentPassage(db, a, latest)).toBeNull();
  expect((await (await retrieve(a, "invoice")).json()).results).toHaveLength(0);
});

test("personal intelligence review and focus do not expose hidden memory, business tasks or other tenants", async () => {
  const a = await fixture(),
    b = await fixture(),
    basic = await fixture("essential");
  const note = async (who: typeof a, content: string, consent = true, sensitive = false) =>
    scoped(db, who, async (tx) => {
      const [r] =
        await tx`INSERT INTO memory_records(customer_id,workspace_id,content,consent,sensitive) VALUES(${who.customer_id},${who.workspace_id},${content},${consent},${sensitive}) RETURNING id`;
      return r.id;
    });
  const first = await note(a, "Morning walk"),
    second = await note(a, " morning   walk "),
    conflict = await note(a, "Evening walk");
  await note(a, "Morning walk", true, true);
  await expect(note(a, "Morning walk", false)).rejects.toThrow();
  await note(b, "Morning walk");
  const api = async (who: typeof a, suffix: string, body?: object) =>
    (await knowledge(db, request("/v1/knowledge" + suffix, body), who, "/v1/knowledge" + suffix))!;
  expect(
    (
      await api(a, "/link", {
        sourceId: second,
        targetId: conflict,
        relation: "contradicts",
        consent: true,
      })
    ).status,
  ).toBe(201);
  const graph = await (await api(a, "")).json();
  expect(graph.review).toHaveLength(2);
  expect(graph.review.map((r: { reason: string }) => r.reason)).toEqual([
    "contradiction",
    "duplicate",
  ]);
  expect(
    graph.review.some(
      (r: { sourceId: string; targetId: string }) => r.sourceId === first || r.targetId === first,
    ),
  ).toBe(true);
  expect((await (await api(b, "")).json()).review).toHaveLength(0);
  const found = await search(
    db,
    request("/v1/search", { q: "morning walk", scope: "personal" }),
    a,
    "/v1/search",
  );
  const searchIds = (await found!.json()).results
    .filter((r: { kind: string }) => r.kind === "memory")
    .map((r: { id: string }) => r.id);
  expect(new Set(searchIds)).toEqual(new Set([first, second]));
  const create = async (
    who: typeof a,
    scope: string,
    title: string,
    dueAt?: string,
    approve = true,
  ) => {
    const { plan } = await (
      await op(who, "/plan", {
        requestId: crypto.randomUUID(),
        command: "Task: " + title,
        scope,
        dueAt,
      })
    ).json();
    if (approve) await op(who, "/decision", { id: plan.id, approve: true });
  };
  const ahead = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
  await create(a, "personal", "Overdue task", ahead(-1));
  await create(a, "personal", "Upcoming task", ahead(48));
  await create(a, "personal", "Unscheduled task");
  await create(a, "personal", "Approval task", undefined, false);
  await create(a, "business", "Business secret", ahead(-1));
  await create(b, "personal", "Foreign secret", ahead(-1));
  const result = await (await api(a, "/brief")).json();
  expect(result.counts).toEqual({
    overdue: 1,
    dueToday: 0,
    dueWeek: 1,
    unscheduled: 1,
    approvals: 1,
  });
  expect(result.focus.map((i: { title: string }) => i.title)).toEqual([
    "Overdue task",
    "Approval task",
    "Upcoming task",
    "Unscheduled task",
  ]);
  expect((await api(basic, "/brief")).status).toBe(403);
});

test("native personal chat requires two explicit grants and never grants account or business access", async () => {
  const a = await fixture(),
    b = await fixture();
  const [session] =
    await db`INSERT INTO sessions(hash,customer_id,expires_at) VALUES(${crypto.randomUUID().replaceAll("-", "").repeat(2)},${a.customer_id},now()+interval '1 hour') RETURNING id`;
  const owner = { ...a, session_id: session.id };
  let calls = 0;
  let documentSeen = "";
  const infer = async (_db: SQL, req: Request) => {
    calls++;
    documentSeen = (await req.json()).documentText;
    return Response.json({ text: "Native synchronized answer" });
  };
  const client = async (suffix: string, body: object) =>
    (await companionClient(
      db,
      request("/v1/companion/client/" + suffix, body),
      "/v1/companion/client/" + suffix,
      infer,
    ))!;
  const pair = async (ownerGrant: boolean, localGrant: boolean, platform = "android-native") => {
    const path = "/v1/companion/owner/pair";
    const created = (await companion(
      db,
      request(path, { label: "Test native", consent: true, chatConsent: ownerGrant }),
      owner,
      path,
    ))!;
    const { pairingCode } = await created.json();
    const connected = await client("pair", {
      credential: pairingCode,
      platform,
      consent: true,
      nativeChatConsent: localGrant,
    });
    expect(connected.status).toBe(200);
    return connected.json();
  };
  const noOwner = await pair(false, true),
    noLocal = await pair(true, false),
    browser = await pair(true, true, "mobile-web"),
    native = await pair(true, true);
  for (const denied of [noOwner, noLocal, browser]) {
    expect(denied.chatEnabled).toBe(false);
    expect((await client("chat/list", { credential: denied.credential })).status).toBe(403);
  }
  expect(native.chatEnabled).toBe(true);
  const credential = native.credential;
  const conversationId = crypto.randomUUID();
  const input = {
    credential,
    conversationId,
    requestId: crypto.randomUUID(),
    prompt: "Native hello",
  };
  expect((await client("chat/send", { ...input, scope: "business" })).status).toBe(403);
  const documentText = "Reviewed private document context";
  expect((await client("chat/send", { ...input, documentText })).status).toBe(400);
  expect(
    (await client("chat/send", { ...input, documentText: "x".repeat(8001), documentConsent: true }))
      .status,
  ).toBe(400);
  expect(
    (await client("chat/send", { ...input, documentText, documentConsent: true })).status,
  ).toBe(200);
  expect(documentSeen).toBe(documentText);
  expect((await client("chat/send", input)).status).toBe(409);
  expect(calls).toBe(1);
  const webPath = "/v1/conversations?id=" + conversationId + "&scope=personal";
  const webRead = (await conversations(db, request(webPath), a, "/v1/conversations"))!;
  const readBack = await webRead.json();
  expect(readBack.conversation.turns[0].answer).toBe("Native synchronized answer");
  expect(JSON.stringify(readBack)).not.toContain(documentText);
  const otherRead = (await conversations(db, request(webPath), b, "/v1/conversations"))!;
  expect(otherRead.status).toBe(404);
  const businessId = crypto.randomUUID();
  const sendPath = "/v1/conversations/send";
  expect(
    (
      await conversations(
        db,
        request(sendPath, {
          scope: "business",
          conversationId: businessId,
          requestId: crypto.randomUUID(),
          prompt: "Private business chat",
        }),
        a,
        sendPath,
        infer,
      )
    )?.status,
  ).toBe(200);
  const listed = await (await client("chat/list", { credential })).json();
  expect(listed.conversations.map((x: { id: string }) => x.id)).toEqual([conversationId]);
  expect((await client("chat/detail", { credential, conversationId: businessId })).status).toBe(
    404,
  );
  await db`UPDATE workspaces SET paused=true WHERE id=${a.workspace_id}`;
  expect((await client("chat/list", { credential })).status).toBe(403);
  await db`UPDATE workspaces SET paused=false WHERE id=${a.workspace_id}`;
  const revokeDuringInference = async () => {
    await db`UPDATE sessions SET revoked_at=now() WHERE id=${session.id}`;
    return Response.json({ text: "Completed in flight but not disclosed" });
  };
  const path = "/v1/companion/client/chat/send";
  const response = (await companionClient(
    db,
    request(path, { ...input, requestId: crypto.randomUUID() }),
    path,
    revokeDuringInference,
  ))!;
  expect(response.status).toBe(403);
  expect(JSON.stringify(await response.json())).not.toContain("Completed in flight");
  expect((await client("chat/list", { credential })).status).toBe(403);
});

test("native briefing is read-only, independently granted, personal-only and revoked", async () => {
  const a = await fixture(),
    b = await fixture(),
    basic = await fixture("essential");
  const pair = async (
    who: typeof a,
    ownerGrant: boolean,
    localGrant: boolean,
    platform = "android-native",
  ) => {
    const [session] =
      await db`INSERT INTO sessions(hash,customer_id,expires_at) VALUES(${crypto.randomUUID().replaceAll("-", "").repeat(2)},${who.customer_id},now()+interval '1 hour') RETURNING id`;
    const owner = { ...who, session_id: session.id };
    const path = "/v1/companion/owner/pair";
    const created = (await companion(
      db,
      request(path, { label: "Brief device", consent: true, briefConsent: ownerGrant }),
      owner,
      path,
    ))!;
    expect(created.status).toBe(201);
    const { pairingCode } = await created.json();
    const connected = await client("pair", {
      credential: pairingCode,
      platform,
      consent: true,
      nativeBriefConsent: localGrant,
    });
    expect(connected.status).toBe(200);
    return { ...(await connected.json()), owner, session };
  };
  const client = async (suffix: string, body: object) =>
    (await companionClient(
      db,
      request("/v1/companion/client/" + suffix, body),
      "/v1/companion/client/" + suffix,
    ))!;
  const create = async (who: typeof a, scope: string, title: string) => {
    const { plan } = await (
      await op(who, "/plan", {
        requestId: crypto.randomUUID(),
        command: "Task: " + title,
        scope,
        dueAt: new Date(Date.now() - 3600000).toISOString(),
      })
    ).json();
    expect((await op(who, "/decision", { id: plan.id, approve: true })).status).toBe(200);
  };
  await create(a, "personal", "Native briefing task");
  await create(a, "business", "Hidden business task");
  await create(b, "personal", "Hidden tenant task");
  const denied = [
    await pair(a, false, true),
    await pair(a, true, false),
    await pair(a, true, true, "mobile-web"),
    await pair(basic, true, true),
  ];
  for (const device of denied) {
    expect(device.briefEnabled).toBe(false);
    expect((await client("brief", { credential: device.credential })).status).toBe(403);
  }
  const { credential, session, briefEnabled, chatEnabled } = await pair(a, true, true);
  expect(briefEnabled).toBe(true);
  expect(chatEnabled).toBe(false);
  expect((await client("chat/list", { credential })).status).toBe(403);
  expect((await client("brief", { credential, scope: "business" })).status).toBe(403);
  const response = await client("brief", { credential });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const brief = await response.json();
  expect(brief.counts.overdue).toBe(1);
  expect(brief.summary).toContain("Native briefing task");
  expect(brief.summary).not.toContain("Hidden");
  expect((await (await client("poll", { credential })).json()).briefEnabled).toBe(true);
  await db`UPDATE workspaces SET tier='essential' WHERE id=${a.workspace_id}`;
  expect((await client("brief", { credential })).status).toBe(403);
  await db`UPDATE workspaces SET tier='pro',paused=true WHERE id=${a.workspace_id}`;
  expect((await client("brief", { credential })).status).toBe(403);
  await db`UPDATE workspaces SET paused=false WHERE id=${a.workspace_id}`;
  await db`UPDATE sessions SET revoked_at=now() WHERE id=${session.id}`;
  expect((await client("brief", { credential })).status).toBe(401);
  const next = await pair(a, true, true);
  const path = "/v1/companion/owner/emergency-stop";
  expect((await companion(db, request(path, { confirm: true }), next.owner, path))?.status).toBe(
    200,
  );
  expect((await client("brief", { credential: next.credential })).status).toBe(401);
});

test("own skills are limited by plan, private to their owner and refused when unsafe", async () => {
  const a = await fixture();
  const b = await fixture();
  const path = "/v1/intelligence/skills";
  const call = async (who: typeof a, body?: object, at = path) => {
    const req = body
      ? request(at, body)
      : new Request("https://app.example" + at, { method: "GET" });
    const res = await assistantSkills(db, req, who, "essential", at);
    return { status: res!.status, body: await res!.json() };
  };
  const file = (name: string) => `---\nname: ${name}\ndescription: Mine\n---\nDo the thing.`;
  for (const name of ["one", "two", "three"])
    expect((await call(a, { file: file(name) })).status).toBe(201);
  expect((await call(a, { file: file("four") })).body.code).toBe("skill_limit");
  // Replacing one of your own does not count as another.
  expect((await call(a, { file: file("one") })).status).toBe(201);
  expect((await call(a, { file: file("daily-planner") })).status).toBe(409);
  expect((await call(a, { file: "no frontmatter" })).status).toBe(400);
  expect((await call(a)).body.skills).toHaveLength(3);
  expect((await call(b)).body.skills).toHaveLength(0);
  expect((await call(b, { name: "one" }, path + "/delete")).status).toBe(404);
  expect((await call(a, { name: "one" }, path + "/delete")).status).toBe(200);
  expect(await ownSkills(db, a)).toHaveLength(2);
});

test("the chat sends the plan's skill and answer room to the model, and nothing higher", async () => {
  const who = await fixture("essential");
  const sent: { body: string }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    sent.push({ body: init!.body! });
    return Response.json({
      choices: [{ message: { content: "done" } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
  }) as unknown as typeof fetch;
  const names = ["TRINITY_INFERENCE_URL", "TRINITY_INFERENCE_TOKEN", "TRINITY_INFERENCE_MODEL"];
  const before = names.map((n) => Bun.env[n]);
  Bun.env[names[0]!] = "https://model.invalid/v1/chat/completions";
  Bun.env[names[1]!] = "t".repeat(32);
  Bun.env[names[2]!] = "local-model";
  try {
    const path = "/v1/intelligence/chat";
    const res = await intelligence(
      db,
      request(path, {
        requestId: crypto.randomUUID(),
        prompt: "/board-advisor and plan my day",
      }),
      who,
      path,
    );
    expect(await res!.json()).toMatchObject({ code: "ok", skills: ["daily-planner"] });
    expect(sent[0]!.body).toContain("# Daily planner");
    expect(sent[0]!.body).not.toContain("# Board advisor");
    expect(sent[0]!.body).toContain('"max_tokens":1000');
  } finally {
    names.forEach((n, i) =>
      before[i] === undefined ? delete Bun.env[n] : (Bun.env[n] = before[i]),
    );
    globalThis.fetch = realFetch;
  }
});

test("what the owner says about themselves is private, bounded and removable", async () => {
  const a = await fixture();
  const b = await fixture();
  const path = "/v1/intelligence/profile";
  const save = async (content: unknown) =>
    (await profileRoute(db, request(path, { content }), a, path))!.status;
  expect(await save("I run a bakery.")).toBe(200);
  expect(await ownerProfile(db, a)).toBe("I run a bakery.");
  expect(await ownerProfile(db, b)).toBe("");
  expect(await save("x".repeat(2001))).toBe(400);
  expect(await save("  ")).toBe(200);
  expect(await ownerProfile(db, a)).toBe("");
});
