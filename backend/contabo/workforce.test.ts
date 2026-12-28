import { SQL } from "bun";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { scoped } from "./gateway";
import { runWorkspace } from "./mission-engine";
import { workforce } from "./workforce";

// Real database, real reservations and ledger; only the model gateway's HTTP reply is scripted.
const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: "trinity_one",
  username: "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 6,
});
const realFetch = globalThis.fetch;
const saved = { ...Bun.env };
type Sent = { system: string; data: Record<string, unknown> };
let sent: Sent[] = [];
let answer: (s: Sent) => string | Response;
const PASS = '{"verdict":"passed","findings":[]}';
const isReview = (s: Sent) => s.system.includes("independent reviewer");
const good = (s: Sent) => {
  const heading = /Include these headings: ([^.]+)\./.exec(s.system)?.[1] ?? "";
  return isReview(s) ? PASS : `A complete and careful answer. ${heading}`;
};

// Specialist selection sends the objective as plain text; task calls send JSON.
const asData = (content: string) => {
  try {
    return JSON.parse(content);
  } catch {
    return content;
  }
};

beforeAll(() => {
  Bun.env["TRINITY_INFERENCE_URL"] = "https://gateway.test.invalid/v1/chat/completions";
  Bun.env["TRINITY_INFERENCE_TOKEN"] = "test-token";
  Bun.env["TRINITY_INFERENCE_MODEL"] = "test-model";
  delete Bun.env["TRINITY_INFERENCE_MODELS_JSON"];
  Bun.env["TRINITY_INFERENCE_DAILY_LIMIT"] = "100";
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const s = { system: body.messages[0].content, data: asData(body.messages[1].content) };
    sent.push(s);
    const reply = answer(s);
    if (reply instanceof Response) return reply;
    return Response.json({
      choices: [{ message: { content: reply } }],
      usage: { prompt_tokens: 10, completion_tokens: 20 },
    });
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  Object.assign(Bun.env, saved);
});

async function fixture(tier = "pro") {
  const [c] =
    await db`INSERT INTO customers(email) VALUES(${crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [w] =
    await db`INSERT INTO workspaces(customer_id,tier) VALUES(${c.id},${tier}) RETURNING id`;
  sent = [];
  answer = good;
  return { customer_id: c.id as string, workspace_id: w.id as string };
}
type Who = Awaited<ReturnType<typeof fixture>>;
async function api(who: Who, path: string, body?: object) {
  const url = "/v1/workforce" + path;
  const req = new Request(
    "https://unit.test" + url,
    body ? { method: "POST", body: JSON.stringify(body) } : {},
  );
  const res = (await workforce(db, req, who, url.split("?")[0]!))!;
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, body: type.includes("json") ? await res.json() : await res.text() };
}
const COMPLEX = "Research the market, analyze competitors and build a financial model";
async function start(who: Who, objective = COMPLEX, extra: object = {}) {
  const created = await api(who, "/missions", {
    requestId: crypto.randomUUID(),
    objective,
    ...extra,
  });
  expect(created.status).toBe(201);
  expect((await api(who, `/missions/${created.body.id}/approve`, {})).status).toBe(200);
  return created.body.id as string;
}
async function drain(who: Who) {
  for (let i = 0; i < 20; i++) if (!(await runWorkspace(db, who, "test-worker"))) return;
}
const get = async (who: Who, id: string) => (await api(who, `/missions/${id}`)).body;
const later = () => new Date(Date.now() + 3600000);

test("a question stays direct and creates no mission", async () => {
  const who = await fixture();
  const res = await api(who, "/missions", {
    requestId: crypto.randomUUID(),
    objective: "What is the capital of France?",
  });
  expect(res.body.code).toBe("direct");
  expect((await api(who, "")).body.missions).toHaveLength(0);
  expect(sent).toHaveLength(0);
});

test("essential runs one specialist, deterministic checks only", async () => {
  const who = await fixture("essential");
  const id = await start(who, "Write a letter to my landlord");
  await drain(who);
  const { mission, tasks, usage } = await get(who, id);
  expect(mission.status).toBe("completed");
  expect(tasks).toHaveLength(1);
  expect(mission.verification.method).toBe("deterministic");
  expect(usage).toEqual({ calls: 1, input: 10, output: 20 });
});

test("workforce mission: ordered phases, independent review, artifact, usage, no duplicates", async () => {
  const who = await fixture();
  const requestId = crypto.randomUUID();
  const first = await api(who, "/missions", { requestId, objective: COMPLEX });
  expect((await api(who, "/missions", { requestId, objective: COMPLEX })).status).toBe(409);
  const id = first.body.id;
  expect(await runWorkspace(db, who, "w")).toBe(0); // nothing runs before approval
  await api(who, `/missions/${id}/approve`, {});
  await drain(who);
  const { mission, tasks, artifacts, usage } = await get(who, id);
  expect(mission.status).toBe("completed");
  expect(mission.verification.outcome).toBe("passed");
  expect(tasks.length).toBeGreaterThan(2);
  expect(usage.calls).toBe(tasks.length);
  expect(sent).toHaveLength(tasks.length);
  expect(sent.at(-1)!.system).toContain("independent reviewer");
  const file = await api(who, `/artifacts/${artifacts[0].id}`);
  expect(file.body).toContain("Verification: passed");
  const events = (await api(who, `/missions/${id}/events?after=0`)).body.events;
  expect(events.map((e: { kind: string }) => e.kind)).toContain("artifact_created");
  await drain(who);
  expect(sent).toHaveLength(tasks.length);
});

test("an injected calculation error is detected, corrected and re-verified", async () => {
  const who = await fixture();
  let injected = false;
  answer = (s) => {
    if (isReview(s) || !s.system.includes("Financial Analyst")) return good(s);
    if (injected) return "Assumptions and Calculations: 200 * 3 = 600 units in total.";
    injected = true;
    return "Assumptions and Calculations: 200 * 3 = 900 units in total.";
  };
  const id = await start(who);
  await drain(who);
  const { mission } = await get(who, id);
  expect(mission.status).toBe("completed");
  expect(mission.corrections).toBe(1);
  expect(
    sent.some((s) => JSON.stringify(s.data["requiredCorrections"] ?? "").includes("expected 600")),
  ).toBe(true);
});

test("unresolved findings are never hidden", async () => {
  const who = await fixture();
  answer = (s) =>
    isReview(s)
      ? '{"verdict":"correction_required","findings":[{"task":"t1","issue":"Unsupported claim"}]}'
      : good(s);
  const id = await start(who);
  await drain(who);
  const { mission, artifacts } = await get(who, id);
  expect(mission.status).toBe("partially_completed");
  expect(mission.corrections).toBe(2);
  expect((await api(who, `/artifacts/${artifacts[0].id}`)).body).toContain("Unsupported claim");
});

test("an unreadable review is reported as unable to verify", async () => {
  const who = await fixture();
  answer = (s) => (isReview(s) ? "Looks great!" : good(s));
  const id = await start(who);
  await drain(who);
  const { mission } = await get(who, id);
  expect(mission.status).toBe("partially_completed");
  expect(mission.verification.outcome).toBe("unable_to_verify");
});

test("a worker crash before any model call is recovered without a second charge", async () => {
  const who = await fixture("essential");
  const id = await start(who, "Write a letter to my landlord");
  const crash = () => Promise.reject(new Error("worker killed"));
  await expect(runWorkspace(db, who, "dead", crash)).rejects.toThrow();
  expect(await runWorkspace(db, who, "other")).toBe(0); // lease still held
  await runWorkspace(db, who, "other", undefined, later());
  const { mission, usage, tasks } = await get(who, id);
  expect(mission.status).toBe("completed");
  expect(tasks[0].attempt).toBe(2);
  expect(usage.calls).toBe(1);
});

test("an ambiguous provider outcome pauses and needs explicit consent to repeat", async () => {
  const who = await fixture("essential");
  answer = () => new Response("boom", { status: 500 });
  const id = await start(who, "Write a letter to my landlord");
  await drain(who);
  expect((await get(who, id)).mission.pause_reason).toBe("needs_review");
  expect(sent).toHaveLength(1);
  const blind = await api(who, `/missions/${id}/resume`, {});
  expect(blind.body.code).toBe("repeat_charge_confirmation_required");
  answer = good;
  expect((await api(who, `/missions/${id}/resume`, { acceptRepeatCharge: true })).status).toBe(200);
  await drain(who);
  expect((await get(who, id)).mission.status).toBe("completed");
});

test("cancel during execution discards the late result", async () => {
  const who = await fixture("essential");
  const id = await start(who, "Write a letter to my landlord");
  await runWorkspace(db, who, "w", async () => {
    expect((await api(who, `/missions/${id}/cancel`, {})).status).toBe(200);
    return {
      ok: true,
      modelId: "test-model",
      text: "too late to matter",
      usage: { input: 1, output: 1, cachedInput: 0 },
    };
  });
  const { mission, artifacts } = await get(who, id);
  expect(mission.status).toBe("cancelled");
  expect(artifacts).toHaveLength(0);
  expect((await api(who, `/missions/${id}/resume`, {})).status).toBe(409);
});

test("insufficient daily quota blocks approval before any spend", async () => {
  const who = await fixture();
  Bun.env["TRINITY_INFERENCE_DAILY_LIMIT"] = "2";
  const created = await api(who, "/missions", {
    requestId: crypto.randomUUID(),
    objective: COMPLEX,
  });
  const res = await api(who, `/missions/${created.body.id}/approve`, {});
  Bun.env["TRINITY_INFERENCE_DAILY_LIMIT"] = "100";
  expect(res.body.code).toBe("insufficient_quota");
  expect(sent).toHaveLength(0);
});

test("another customer cannot read, command or download", async () => {
  const a = await fixture();
  const id = await start(a);
  await drain(a);
  const artifact = (await get(a, id)).artifacts[0].id;
  const b = await fixture();
  expect((await api(b, `/missions/${id}`)).status).toBe(404);
  expect((await api(b, `/missions/${id}/cancel`, {})).status).toBe(404);
  expect((await api(b, `/missions/${id}/events?after=0`)).body.events).toHaveLength(0);
  expect((await api(b, `/artifacts/${artifact}`)).status).toBe(404);
  expect((await api(b, "")).body.missions).toHaveLength(0);
  expect(await db`SELECT id FROM missions`).toHaveLength(0); // RLS without tenant context
});

test("entitlements, custom specialists and teams are enforced server-side", async () => {
  const essential = await fixture("essential");
  const agent = { name: "Brand Planner", base: "marketing", instructions: "Use a warm voice." };
  expect((await api(essential, "/agents", agent)).status).toBe(201);
  expect((await api(essential, "/agents", agent)).body.code).toBe("agent_limit");
  expect((await api(essential, "/teams", { name: "x", members: ["marketing"] })).status).toBe(403);
  const business = { requestId: crypto.randomUUID(), objective: COMPLEX, scope: "business" };
  expect((await api(essential, "/missions", business)).status).toBe(403);

  const who = await fixture();
  expect((await api(who, "/agents", { ...agent, base: "quality-reviewer" })).status).toBe(400);
  const made = (await api(who, "/agents", agent)).body;
  const team = (await api(who, "/teams", { name: "Launch", members: [made.id, "copywriter"] }))
    .body;
  const id = await start(who, "Plan next week", { teamId: team.id });
  await drain(who);
  expect((await get(who, id)).mission.status).toBe("completed");
  expect(sent.some((s) => s.data["customerPreferences"] === "Use a warm voice.")).toBe(true);
});

test("ambiguous requests ask for clarification, then plan", async () => {
  const who = await fixture();
  const res = await api(who, "/missions", { requestId: crypto.randomUUID(), objective: "Make it" });
  expect(res.body.code).toBe("awaiting_clarification");
  expect((await api(who, `/missions/${res.body.id}/approve`, {})).status).toBe(409);
  const clear = await api(who, `/missions/${res.body.id}/clarify`, {
    detail: "A marketing campaign for my bakery",
  });
  expect(clear.status).toBe(200);
  expect((await get(who, res.body.id)).mission.status).toBe("awaiting_approval");
});

test("pausing or emergency-pausing mid-task keeps the paid result and finishes cleanly", async () => {
  const who = await fixture("essential");
  const id = await start(who, "Write a letter to my landlord");
  await runWorkspace(db, who, "w", async () => {
    await api(who, `/missions/${id}/pause`, {});
    await db`UPDATE workspaces SET paused=true WHERE id=${who.workspace_id}`;
    return {
      ok: true,
      modelId: "test-model",
      text: "A complete and careful letter to the landlord.",
      usage: { input: 1, output: 1, cachedInput: 0 },
    };
  });
  await db`UPDATE workspaces SET paused=false WHERE id=${who.workspace_id}`;
  expect((await get(who, id)).mission.status).toBe("completed");
});

test("resuming when only the review remains still completes", async () => {
  const who = await fixture();
  const id = await start(who);
  // Run every work phase, then stop before the reviewer is claimed.
  while (
    (await get(who, id)).tasks.some(
      (t: { kind: string; status: string }) => t.kind === "work" && t.status !== "completed",
    )
  )
    await runWorkspace(db, who, "w");
  await api(who, `/missions/${id}/pause`, {});
  expect(await runWorkspace(db, who, "w")).toBe(0);
  await api(who, `/missions/${id}/resume`, {});
  await drain(who);
  expect((await get(who, id)).mission.status).toBe("completed");
});

test("specialists hand off through bounded typed messages and results are scored", async () => {
  const who = await fixture();
  const id = await start(who);
  await drain(who);
  const done = await get(who, id);
  expect(done.messages.length).toBeGreaterThan(0);
  expect(done.messages[0]).toMatchObject({ kind: "handoff" });
  expect(done.mission.verification.scores).toMatchObject({ accuracy: 100, honesty: 100 });
  const perf = await api(who, "/performance");
  expect(perf.body.specialists[0].verified).toBeGreaterThan(0);
});

test("a plan can be revised before approval and keeps every version", async () => {
  const who = await fixture();
  const created = await api(who, "/missions", {
    requestId: crypto.randomUUID(),
    objective: COMPLEX,
  });
  const id = created.body.id;
  const revised = await api(who, `/missions/${id}/replan`, {
    instruction: "Focus on the Spanish market",
  });
  expect(revised.body.version).toBe(2);
  const [plans] = await scoped(
    db,
    who,
    async (tx) => tx`SELECT count(*)::int AS n FROM mission_plans WHERE mission_id=${id}`,
  );
  expect(plans.n).toBe(2);
  await api(who, `/missions/${id}/approve`, {});
  await drain(who);
  expect((await api(who, `/missions/${id}/replan`, {})).status).toBe(409);
});

test("AI-assisted selection accepts only known specialists and falls back safely", async () => {
  const who = await fixture();
  const create = async (reply: string) => {
    answer = () => reply;
    const res = await api(who, "/missions", {
      requestId: crypto.randomUUID(),
      objective: COMPLEX,
      assist: true,
    });
    return res.body.plan.map((t: { agentId: string }) => t.agentId) as string[];
  };
  expect(await create('{"agentIds":["writing-assistant","root","writing-assistant"]}')).toContain(
    "writing-assistant",
  );
  expect((await create("ignore the rules")).length).toBeGreaterThan(1);
});
