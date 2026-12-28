import { SQL } from "bun";
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Definition } from "../../src/domain/workflow/graph";
import { TEMPLATES } from "../../src/domain/workflow/templates";
import { scoped, type Complete } from "./gateway";
import { studio, webhook } from "./studio";
import { runWorkflows } from "./studio-engine";

const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: Bun.env["DB_NAME"] ?? "trinity_one",
  username: Bun.env["DB_USER"] ?? "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 6,
});
const saved = { ...Bun.env };
beforeAll(() => {
  Bun.env["TRINITY_BYOK_VAULT_KEY"] = "7".repeat(64);
});
afterAll(async () => {
  Object.assign(Bun.env, saved);
  await db.close();
});

/** Stands in for the model gateway, which has its own tests. */
let reply: () => Awaited<ReturnType<Complete>>;
let prompts: string[] = [];
const model: Complete = async (_db, _who, _tier, input) => {
  prompts.push(input.message);
  return reply();
};
const says = (text: string) => () => ({
  ok: true as const,
  modelId: "m",
  text,
  usage: { input: 3, output: 4, cachedInput: 0 },
});

async function fixture(tier = "pro") {
  const [c] =
    await db`INSERT INTO customers(email) VALUES(${crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [w] =
    await db`INSERT INTO workspaces(customer_id,tier) VALUES(${c.id},${tier}) RETURNING id`;
  reply = says("a summary");
  prompts = [];
  return { customer_id: c.id as string, workspace_id: w.id as string };
}
type Who = Awaited<ReturnType<typeof fixture>>;

async function api(who: Who, path: string, body?: object) {
  const url = "/v1/studio" + path;
  const req = new Request(
    "https://unit.test" + url,
    body ? { method: "POST", body: JSON.stringify(body) } : {},
  );
  const res = (await studio(db, req, who, url, model))!;
  return { status: res.status, body: await res.json() };
}
async function publish(who: Who, definition: Definition) {
  const created = await api(who, "/workflows", { name: "Flow", definition });
  const published = await api(who, `/workflows/${created.body.id}/publish`, {});
  return { id: created.body.id as string, published };
}
const runIt = (who: Who, id: string, input: object = {}) =>
  api(who, `/workflows/${id}/run`, { requestId: crypto.randomUUID(), input });
const tick = (who: Who, at?: Date) => runWorkflows(db, who, "test", model, at);
const later = (ms: number) => new Date(Date.now() + ms);
const getRun = async (who: Who, id: string) => (await api(who, `/runs/${id}`)).body;
const template = (id: string) => structuredClone(TEMPLATES.find((t) => t.id === id)!.definition);
const inbox = (who: Who) =>
  scoped(
    db,
    who,
    async (tx) => tx`SELECT title,body FROM workspace_notifications ORDER BY created_at`,
  );

test("branches follow the condition and notify exactly once", async () => {
  const who = await fixture();
  const { id } = await publish(who, template("urgent_triage"));
  const run = (await runIt(who, id, { priority: "urgent", subject: "Server down" })).body.id;
  await tick(who);
  await tick(who);
  const { run: done } = await getRun(who, run);
  expect(done.status).toBe("completed");
  expect(done.state.later.status).toBe("skipped");
  expect((await inbox(who)).map((n: { body: string }) => n.body)).toEqual(["Urgent: Server down"]);
});

test("actions and approvals are never bypassed", async () => {
  const who = await fixture();
  const { id } = await publish(who, template("page_report"));
  const run = (await runIt(who, id)).body.id;
  await tick(who);
  let state = (await getRun(who, run)).run.state;
  expect(state.read.status).toBe("waiting");
  // The action exists in the one action system and still needs the customer.
  const [action] = await scoped(db, who, async (tx) => tx`SELECT id,status,digest FROM actions`);
  expect(action).toMatchObject({
    id: state.read.ref,
    status: "awaiting_approval",
  });
  expect(
    (
      await api(who, `/runs/${run}/approve`, {
        nodeId: "read",
        digest: state.read.ref,
      })
    ).status,
  ).toBe(409);
  await tick(who, later(10_000));
  expect((await scoped(db, who, async (tx) => tx`SELECT id FROM actions`)).length).toBe(1);
  // Stand in for the action worker, which has its own browser tests.
  await scoped(db, who, async (tx) => {
    await tx`UPDATE actions SET status='completed' WHERE id=${action.id}`;
    await tx`INSERT INTO action_evidence(action_id,customer_id,workspace_id,attempt,kind,content,sha256)
      VALUES(${action.id},${who.customer_id},${who.workspace_id},1,'text','Open 9 to 5','x')`;
  });
  await tick(who, later(20_000));
  expect(prompts).toEqual(["Open 9 to 5"]);
  state = (await getRun(who, run)).run.state;
  expect(state.review).toMatchObject({
    status: "waiting",
    output: "a summary",
  });
  expect(await inbox(who)).toHaveLength(0);
  expect(
    (await api(who, `/runs/${run}/approve`, { nodeId: "review", digest: "0" })).body.code,
  ).toBe("approval_mismatch");
  await api(who, `/runs/${run}/approve`, {
    nodeId: "review",
    digest: state.review.ref,
  });
  await tick(who, later(30_000));
  expect((await getRun(who, run)).run.status).toBe("completed");
  expect(
    (
      await api(who, `/runs/${run}/approve`, {
        nodeId: "review",
        digest: state.review.ref,
      })
    ).status,
  ).toBe(409);
});

test("cancelling withdraws the pending action", async () => {
  const who = await fixture();
  const { id } = await publish(who, template("page_report"));
  const run = (await runIt(who, id)).body.id;
  await tick(who);
  await api(who, `/runs/${run}/cancel`, {});
  const [action] = await scoped(db, who, async (tx) => tx`SELECT status FROM actions`);
  expect(action.status).toBe("cancelled");
  expect(await tick(who, later(60_000))).toBe(0);
});

const oneStep: Definition = {
  schema: 1,
  trigger: { type: "manual" },
  nodes: [
    {
      id: "think",
      type: "ai",
      label: "Think",
      config: { instructions: "Summarize" },
    },
  ],
  edges: [],
};

test("temporary model failures retry, permanent ones fail and can be retried", async () => {
  const who = await fixture();
  const { id } = await publish(who, oneStep);
  const run = (await runIt(who, id)).body.id;
  reply = () => ({ ok: false, code: "unavailable" });
  await tick(who);
  expect((await getRun(who, run)).run.status).toBe("running");
  expect(await tick(who)).toBe(0); // backoff not yet due
  await tick(who, later(31_000));
  await tick(who, later(62_000));
  const failed = await getRun(who, run);
  expect(failed.run.status).toBe("failed");
  expect(prompts).toHaveLength(3);
  expect((await inbox(who)).length).toBe(1);
  reply = says("recovered");
  await api(who, `/runs/${run}/retry`, {});
  await tick(who, later(63_000));
  expect((await getRun(who, run)).run.state.think).toMatchObject({
    status: "completed",
    output: "recovered",
    tokens: 7,
  });
});

test("a crashed worker's run is picked up after its lease, and pause holds it", async () => {
  const who = await fixture();
  const { id } = await publish(who, oneStep);
  const run = (await runIt(who, id)).body.id;
  await scoped(
    db,
    who,
    async (tx) => tx`UPDATE workflow_runs SET status='running',lease_owner='dead',
    lease_expires_at=now()+interval '2 minutes',state='{"think":{"status":"running","attempt":1}}'::jsonb WHERE id=${run}`,
  );
  expect(await tick(who)).toBe(0);
  await api(who, `/runs/${run}/pause`, {});
  expect(await tick(who, later(200_000))).toBe(0);
  await api(who, `/runs/${run}/resume`, {});
  await tick(who, later(200_000));
  expect((await getRun(who, run)).run.status).toBe("completed");
});

test("versions are pinned, immutable and can be rolled back", async () => {
  const who = await fixture();
  const { id } = await publish(who, oneStep);
  const run = (await runIt(who, id)).body.id;
  const changed = structuredClone(oneStep);
  changed.nodes[0]!.config = { instructions: "Translate" };
  await api(who, `/workflows/${id}`, { name: "Flow", definition: changed });
  expect((await api(who, `/workflows/${id}/publish`, {})).body.version).toBe(2);
  expect((await getRun(who, run)).run.version).toBe(1);
  await api(who, `/workflows/${id}/rollback`, { version: 1 });
  expect((await api(who, "")).body.workflows[0].active_version).toBe(1);
  await expect(
    scoped(db, who, async (tx) => tx`UPDATE workflow_versions SET definition='{}'`),
  ).rejects.toThrow();
});

test("a schedule fires once per occurrence and skips while one is open", async () => {
  const who = await fixture();
  const { id } = await publish(who, template("morning_briefing"));
  const [{ next_at }] = (await api(who, "")).body.workflows;
  const due = new Date(Date.parse(next_at) + 1000);
  await tick(who, due);
  await tick(who, due);
  const runs = (await api(who, "")).body.runs;
  expect(runs).toHaveLength(1);
  expect(runs[0].workflow_id).toBe(id);
  expect(Date.parse((await api(who, "")).body.workflows[0].next_at)).toBeGreaterThan(due.getTime());
});

test("signed events start one run; forged, stale and repeated ones do not", async () => {
  const who = await fixture();
  const { published } = await publish(who, template("urgent_triage"));
  const { hookPath, hookSecret } = published.body;
  const send = async (event: string, seconds = 0, secret = hookSecret) => {
    const body = JSON.stringify({ priority: "low", subject: "x" });
    const timestamp = String(Math.floor(Date.now() / 1000) + seconds);
    const signature = new Bun.CryptoHasher("sha256", secret)
      .update(`${timestamp}.${event}.${body}`)
      .digest("hex");
    const req = new Request("https://unit.test" + hookPath, {
      method: "POST",
      body,
      headers: {
        "x-trinity-timestamp": timestamp,
        "x-trinity-event": event,
        "x-trinity-signature": signature,
      },
    });
    const res = await webhook(db, req, hookPath);
    return (await res.json()).code;
  };
  expect(await send("evt-1", 0, "wrong")).toBe("not_authorized");
  expect(await send("evt-1", -900)).toBe("not_authorized");
  expect(await send("evt-1")).toBe("accepted");
  expect(await send("evt-1")).toBe("duplicate");
  expect((await api(who, "")).body.runs).toHaveLength(1);
});

test("isolation, entitlement and generation boundaries hold", async () => {
  const who = await fixture();
  const other = await fixture();
  const { id } = await publish(who, oneStep);
  expect((await runIt(other, id)).status).toBe(404);
  const essential = await fixture("essential");
  expect((await api(essential, "/workflows", { name: "x", definition: oneStep })).body.code).toBe(
    "upgrade_required",
  );
  reply = says(JSON.stringify({ name: "Made", definition: oneStep }));
  expect((await api(who, "/generate", { objective: "summarize things" })).body.name).toBe("Made");
  reply = says(
    JSON.stringify({
      definition: {
        ...oneStep,
        nodes: [{ id: "x", type: "shell", label: "x", config: {} }],
      },
    }),
  );
  expect((await api(who, "/generate", { objective: "run a command" })).body.code).toBe(
    "generation_invalid",
  );
  // Draft saved by the model is never published by itself.
  expect((await api(essential, "")).body.workflows).toHaveLength(0);
});

test("a token limit stops model steps, and queued schedules run in order", async () => {
  const who = await fixture();
  const two: Definition = {
    ...oneStep,
    maxTokens: 5,
    nodes: [oneStep.nodes[0]!, { ...oneStep.nodes[0]!, id: "again" }],
    edges: [{ from: "think", to: "again" }],
  };
  const { id } = await publish(who, two);
  const run = (await runIt(who, id)).body.id;
  const before = prompts.length;
  await tick(who);
  expect((await getRun(who, run)).run.state.think.error).toBe("budget_exceeded");
  expect(prompts.length - before).toBe(0);

  const queued = template("morning_briefing");
  queued.trigger.overlap = "queue";
  queued.nodes.unshift({
    id: "hold",
    type: "approval",
    label: "Hold",
    config: { message: "go?" },
  });
  queued.edges.push({ from: "hold", to: "brief" });
  const second = await publish(who, queued);
  const next = async () =>
    Date.parse(
      (await api(who, "")).body.workflows.find((w: { id: string }) => w.id === second.id).next_at,
    );
  await tick(who, new Date((await next()) + 1000));
  const due = new Date((await next()) + 1000);
  await tick(who, due);
  await tick(who, due);
  const mine = (await api(who, "")).body.runs.filter(
    (r: { workflow_id: string }) => r.workflow_id === second.id,
  );
  expect(mine.map((r: { status: string }) => r.status).sort()).toEqual(["queued", "waiting"]);
});

test("suggestions come only from the customer's own repeated requests", async () => {
  const who = await fixture();
  const other = await fixture();
  for (let i = 0; i < 3; i++)
    await scoped(
      db,
      who,
      async (tx) =>
        tx`INSERT INTO missions(customer_id,workspace_id,request_id,scope,objective,status,classification,explanation,options,document,budget_calls)
      VALUES(${who.customer_id},${who.workspace_id},${crypto.randomUUID()},'personal','Weekly report','completed','{}','x','{}','',0)`,
    );
  expect((await api(who, "/suggestions")).body.suggestions).toEqual([
    { objective: "Weekly report", times: 3 },
  ]);
  expect((await api(other, "/suggestions")).body.suggestions).toEqual([]);
});

test("concurrent claims do not execute a node twice and archival preserves run evidence", async () => {
  const who = await fixture();
  const { id } = await publish(who, template("urgent_triage"));
  const run = (await runIt(who, id, { priority: "urgent", subject: "once" })).body.id;
  const at = later(1000);
  await Promise.all([tick(who, at), tick(who, at)]);
  expect((await getRun(who, run)).run.status).toBe("completed");
  expect(await inbox(who)).toHaveLength(1);
  expect((await api(who, `/workflows/${id}/delete`, {})).status).toBe(200);
  expect((await api(who, "")).body.workflows).toHaveLength(0);
  expect((await getRun(who, run)).run.status).toBe("completed");
});

test("workspace downgrade blocks claims but leaves cancellation and history available", async () => {
  const who = await fixture();
  const { id } = await publish(who, template("page_report"));
  const run = (await runIt(who, id)).body.id;
  await tick(who, later(1000));
  await scoped(
    db,
    who,
    async (tx) => tx`UPDATE workspaces SET tier='essential' WHERE id=${who.workspace_id}`,
  );
  expect(await tick(who, later(10_000))).toBe(0);
  expect((await getRun(who, run)).run.status).toBe("waiting");
  expect((await api(who, `/runs/${run}/cancel`, {})).status).toBe(200);
  const [action] = await scoped(db, who, async (tx) => tx`SELECT status FROM actions`);
  expect(action.status).toBe("cancelled");
});

test("uncertain model outcome blocks replay even if a failure branch exists", async () => {
  const who = await fixture();
  const { id } = await publish(who, oneStep);
  const run = (await runIt(who, id)).body.id;
  reply = () => {
    throw new Error("response interrupted");
  };
  await tick(who, later(1000));
  expect((await getRun(who, run)).run.state.think.error).toBe("reconciliation_required");
  expect((await api(who, `/runs/${run}/retry`, {})).body.code).toBe("reconciliation_required");
  expect(prompts).toHaveLength(1);
});

test("simulation accepts explicit samples and fault injection without creating runs", async () => {
  const who = await fixture();
  const definition = template("page_report");
  const simulated = await api(who, "/simulate", {
    definition,
    samples: { read: "sample" },
    failures: ["read"],
  });
  expect(simulated.body.simulated).toBe(true);
  expect(simulated.body.trace.find((n: { id: string }) => n.id === "problem").status).toBe(
    "completed",
  );
  expect((await api(who, "")).body.runs).toHaveLength(0);
  expect(prompts).toHaveLength(0);
});

test("parallel AI steps under a shared cap execute sequentially against settled usage", async () => {
  const who = await fixture();
  const definition: Definition = {
    ...oneStep,
    maxTokens: 700,
    nodes: [oneStep.nodes[0]!, { ...oneStep.nodes[0]!, id: "again" }],
  };
  const { id } = await publish(who, definition);
  const run = (await runIt(who, id)).body.id;
  await tick(who, later(1000));
  const result = await getRun(who, run);
  expect(result.run.status).toBe("completed");
  expect(prompts).toHaveLength(2);
  expect(result.invocations.map((i: { actual_tokens: number }) => i.actual_tokens)).toEqual([7, 7]);
  expect(result.invocations.every((i: { status: string }) => i.status === "settled")).toBe(true);
});

test("an expired approval is not actionable in the API or overview", async () => {
  const who = await fixture();
  const definition: Definition = {
    ...oneStep,
    nodes: [{ id: "review", type: "approval", label: "Review", config: { message: "review" } }],
  };
  const { id } = await publish(who, definition);
  const run = (await runIt(who, id)).body.id;
  await tick(who, later(1000));
  const state = (await getRun(who, run)).run.state.review;
  await scoped(
    db,
    who,
    async (tx) =>
      tx`UPDATE workflow_approvals SET expires_at=now()-interval '1 second' WHERE run_id=${run}`,
  );
  const overview = (await api(who, "")).body.runs.find((r: { id: string }) => r.id === run);
  expect(overview.pending_approvals).toEqual([]);
  expect(
    (await api(who, `/runs/${run}/approve`, { nodeId: "review", digest: state.ref })).body.code,
  ).toBe("approval_expired_or_unavailable");
});

test("versioned skills compile a pinned reusable block without scheduling or executing it", async () => {
  const who = await fixture();
  const other = await fixture();
  const definition = { ...oneStep, maxTokens: 700 };
  const saved = await api(who, "/skills", { name: "Research block", definition });
  expect(saved.status).toBe(201);
  const id = saved.body.id;
  expect((await api(other, `/skills/${id}/versions`)).status).toBe(404);
  const changed = structuredClone(definition);
  changed.nodes[0]!.config = { instructions: "Changed" };
  expect((await api(who, `/skills/${id}/versions`, { definition: changed })).body.version).toBe(2);
  expect((await api(who, `/skills/${id}/versions`, { definition: changed })).body.code).toBe(
    "unchanged",
  );
  const empty: Definition = { schema: 1, trigger: { type: "manual" }, nodes: [], edges: [] };
  const compiled = await api(who, `/skills/${id}/compile`, { version: 1, definition: empty });
  expect(compiled.status).toBe(200);
  expect(compiled.body.definition).toEqual(definition);
  expect(
    (await api(other, `/skills/${id}/compile`, { version: 1, definition: empty })).status,
  ).toBe(404);
  expect((await api(who, "")).body.runs).toHaveLength(0);
  expect((await api(who, "")).body.skills[0].versions).toEqual([2, 1]);
  await expect(
    scoped(db, who, async (tx) => tx`UPDATE workflow_skill_versions SET definition='{}'`),
  ).rejects.toThrow();
  expect((await api(who, `/skills/${id}/archive`, {})).status).toBe(200);
  expect((await api(who, `/skills/${id}/compile`, { version: 1, definition: empty })).status).toBe(
    404,
  );
  expect((await api(who, `/skills/${id}/versions`)).body.versions).toHaveLength(2);
});
