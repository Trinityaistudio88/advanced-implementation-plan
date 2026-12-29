import { expect, test } from "bun:test";
import type { Definition } from "../../src/domain/workflow/graph";
import { toBundle } from "../../src/domain/workflow/skill";
import { scoped } from "./gateway";
import { webhook } from "./studio";
import {
  answer,
  api,
  db,
  fixture,
  getRun,
  inbox,
  later,
  model,
  prompts,
  publish,
  runIt,
  says,
  template,
  tick,
  type Who,
  setupStudioEnvironment,
} from "./studio-testkit";

setupStudioEnvironment();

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
  // The owner is told a decision is waiting; the step after it has not run.
  expect((await inbox(who)).map((n: { body: string }) => n.body)).toEqual([
    "This automation is waiting for your decision.",
  ]);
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
  answer(() => ({ ok: false, code: "unavailable" }));
  await tick(who);
  expect((await getRun(who, run)).run.status).toBe("running");
  expect(await tick(who)).toBe(0); // backoff not yet due
  await tick(who, later(31_000));
  await tick(who, later(62_000));
  const failed = await getRun(who, run);
  expect(failed.run.status).toBe("failed");
  expect(prompts).toHaveLength(3);
  expect((await inbox(who)).length).toBe(1);
  answer(says("recovered"));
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
  answer(says(JSON.stringify({ name: "Made", definition: oneStep })));
  expect((await api(who, "/generate", { objective: "summarize things" })).body.name).toBe("Made");
  answer(
    says(
      JSON.stringify({
        definition: {
          ...oneStep,
          nodes: [{ id: "x", type: "shell", label: "x", config: {} }],
        },
      }),
    ),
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
  answer(() => {
    throw new Error("response interrupted");
  });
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
  // The inserted skill is recorded so its results can be measured by version.
  expect(compiled.body.definition).toEqual({ ...definition, skills: [{ id, version: 1 }] });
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

test("a successful run becomes a described skill, and a skill file is validated on import", async () => {
  const who = await fixture();
  const other = await fixture();
  const definition: Definition = {
    schema: 1,
    trigger: { type: "manual" },
    nodes: [{ id: "note", type: "notify", label: "Note", config: { message: "Hi {{input.who}}" } }],
    edges: [],
  };
  const id = (await api(who, "/workflows", { name: "Weekly audit", definition })).body.id;
  await api(who, `/workflows/${id}/publish`, {});
  const runId = (
    await api(who, `/workflows/${id}/run`, { input: { who: "me" }, requestId: crypto.randomUUID() })
  ).body.id;
  const early = await api(who, "/skills", { name: "Too early", runId });
  expect(early.body.code).toBe("run_not_successful");
  await tick(who, later(1000));

  // Editing the draft afterwards must not change what was proven.
  const edited = structuredClone(definition);
  edited.nodes[0]!.config = { message: "Changed" };
  await api(who, `/workflows/${id}`, { name: "Weekly audit", definition: edited });
  expect((await api(other, "/skills", { name: "Stolen", runId })).body.code).toBe(
    "run_not_successful",
  );
  const saved = await api(who, "/skills", { name: "Audit", description: "Weekly", runId });
  expect(saved.status).toBe(201);
  const [skill] = (await api(who, "")).body.skills;
  expect(skill).toMatchObject({ name: "Audit", description: "Weekly", provenTokens: 0 });
  expect(skill.manifest).toMatchObject({ steps: 1, risk: 0, inputs: ["input.who"] });

  const stored = (await api(who, `/skills/${saved.body.id}/versions`)).body.versions[0].definition;
  expect(stored.nodes[0].config.message).toBe("Hi {{input.who}}");
  const bundle = toBundle("Audit", "Weekly", stored);
  const imported = await api(other, "/skills", { bundle });
  expect(imported.status).toBe(201);
  // Importing runs, schedules and permits nothing.
  const theirs = (await api(other, "")).body;
  expect([theirs.runs, theirs.workflows]).toEqual([[], []]);
  expect(theirs.skills[0].provenTokens).toBeNull();

  const refused = async (b: object) => (await api(other, "/skills", { bundle: b })).body.code;
  expect(await refused({ ...bundle, name: "B", permissions: ["all"] })).toBe("invalid_skill_file");
  expect(await refused({ ...bundle, name: "B", format: "other/1" })).toBe("invalid_skill_file");
  const script = structuredClone(bundle);
  script.name = "B";
  script.definition.nodes[0]!.type = "script" as never;
  expect(await refused(script)).toBe("invalid_workflow");
});

test("a question takes a typed answer, fetched text is remembered only after approval", async () => {
  const who = await fixture();
  const other = await fixture();
  const flow: Definition = {
    schema: 1,
    trigger: { type: "manual" },
    nodes: [
      { id: "who", type: "ask", label: "Ask", config: { message: "Which client?" } },
      {
        id: "keep",
        type: "remember",
        label: "Keep",
        config: { content: "Client {{steps.who.output}}" },
      },
    ],
    edges: [{ from: "who", to: "keep" }],
  };
  const { id } = await publish(who, flow);
  const run = (await runIt(who, id)).body.id;
  const stored = () => scoped(db, who, async (tx) => tx`SELECT content FROM memory_records`);
  const waitingOn = async (node: string) => {
    await tick(who, later(10_000 * (node === "who" ? 1 : 2)));
    return (await getRun(who, run)).run.state[node];
  };
  const asked = await waitingOn("who");
  const decide = (by: Who, verb: string, node: string, digest: string, text?: string) =>
    api(by, `/runs/${run}/${verb}`, { nodeId: node, digest, text });
  expect((await decide(who, "approve", "who", asked.ref)).body.code).toBe("illegal_state");
  expect((await decide(who, "answer", "who", asked.ref, " ")).body.code).toBe("invalid_answer");
  expect((await decide(other, "answer", "who", asked.ref, "x")).status).toBe(404);
  expect((await decide(who, "answer", "who", asked.ref, "Acme")).status).toBe(200);
  const proposed = await waitingOn("keep");
  expect(proposed.output).toBe("Client Acme");
  expect(await stored()).toHaveLength(0);
  expect((await decide(who, "approve", "keep", proposed.ref)).status).toBe(200);
  expect((await stored()).map((r: { content: string }) => r.content)).toEqual(["Client Acme"]);
  expect((await inbox(who)).length).toBe(2);
});

test("pausing by date stops automatic starts but not the owner", async () => {
  const who = await fixture();
  const schedule = { at: "09:00", days: [0, 1, 2, 3, 4, 5, 6], timezone: "UTC" };
  const { id } = await publish(who, {
    schema: 1,
    trigger: { type: "schedule", schedule },
    nodes: [{ id: "n", type: "notify", label: "N", config: { message: "hi" } }],
    edges: [],
  });
  const until = later(14 * 86_400_000);
  expect((await api(who, `/workflows/${id}/snooze`, { until: "2001-01-01" })).status).toBe(400);
  expect((await api(who, `/workflows/${id}/snooze`, { until: until.toISOString() })).status).toBe(
    200,
  );
  await tick(who, later(2 * 86_400_000));
  expect((await api(who, "")).body.runs).toHaveLength(0);
  const next = (await api(who, "")).body.workflows[0].next_at;
  expect(Date.parse(next)).toBeGreaterThan(until.getTime());
  expect((await runIt(who, id)).status).toBe(201);
});

test("a skill keeps tested examples and is started by name without a model", async () => {
  const who = await fixture();
  const definition = {
    schema: 1,
    trigger: { type: "manual" },
    nodes: [{ id: "a", type: "format", label: "A", config: { template: "Hi {{input.who}}" } }],
    edges: [],
  };
  const saved = (await api(who, "/skills", { name: "Greeting", definition })).body;
  const versions = `/skills/${saved.id}/versions`;
  const added = await api(who, versions, {
    examples: [{ name: "Ana", input: { who: "Ana" }, contains: "Hi Ana" }],
  });
  expect(added.status).toBe(201);
  const broken = await api(who, versions, {
    definition: {
      ...definition,
      nodes: [{ ...definition.nodes[0], config: { template: "Bye" } }],
    },
  });
  expect(broken.status).toBe(409);
  expect(broken.body.failed).toEqual(["Ana"]);

  // No call function is supplied a model: a name match must not need one.
  const started = (await api(who, "/generate", { objective: "Use the greeting skill" })).body;
  expect(started.skillId).toBe(saved.id);
  expect(started.definition.nodes).toHaveLength(1);
});

test("a legacy run due in the same millisecond is claimed", async () => {
  const who = await fixture();
  const { id } = await publish(who, template("morning_briefing"));
  await runIt(who, id);
  await scoped(
    db,
    who,
    async (tx) => tx`UPDATE workflow_runs SET wake_at='2030-01-01T00:00:00.123456Z'`,
  );
  expect(await tick(who, new Date("2030-01-01T00:00:00.123Z"))).toBe(1);
});
