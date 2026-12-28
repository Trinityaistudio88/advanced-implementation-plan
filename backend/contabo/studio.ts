import type { SQL } from "bun";
import {
  nextRun,
  simulate,
  validate,
  type Definition,
  type States,
} from "../../src/domain/workflow/graph";
import { TEMPLATES } from "../../src/domain/workflow/templates";
import { hasFeature } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import { sha256 } from "./action-engine";
import { actions } from "./actions";
import { seal, unseal, vaultConfig } from "./connections";
import { complete, scoped, type Complete } from "./gateway";
import { randomSecret } from "./google-oauth";
import type { OperationIdentity } from "./operations";
import { ask, event, startRun } from "./studio-engine";
import { workforce } from "./workforce";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const route = (path: string, pattern: string) =>
  new RegExp(`^/v1/studio${pattern.replaceAll(":id", `(${UUID})`)}$`, "i").exec(path);
type Input = Record<string, unknown>;

export const studioLimits = (tier: Tier) =>
  tier === "omni" ? { workflows: 50, runsPerDay: 500 } : { workflows: 10, runsPerDay: 100 };

const name = (v: unknown) =>
  typeof v === "string" && v.trim() && v.length <= 120 ? v.trim() : null;
const small = (v: unknown) => JSON.stringify(v ?? {}).length <= 16_000;

async function overview(tx: SQL, tier: Tier) {
  const workflows =
    await tx`SELECT id,name,draft,active_version,enabled,next_at FROM workflows ORDER BY updated_at DESC`;
  const runs =
    await tx`SELECT r.id,r.workflow_id,r.version,r.status,r.state,r.created_at,r.updated_at,w.name
    FROM workflow_runs r JOIN workflows w ON w.id=r.workflow_id ORDER BY r.created_at DESC LIMIT 30`;
  // Measured from stored runs only; nothing is estimated.
  const [stats] = await tx`SELECT count(*) FILTER (WHERE status='completed')::int AS completed,
      count(*) FILTER (WHERE status='failed')::int AS failed,
      count(*) FILTER (WHERE status IN ('queued','running','waiting','paused'))::int AS open
    FROM workflow_runs WHERE created_at>now()-interval '30 days'`;
  const health = await tx`SELECT workflow_id,
      count(*) FILTER (WHERE status='completed')::int AS completed,
      count(*) FILTER (WHERE status='failed')::int AS failed,
      round(avg(extract(epoch FROM updated_at-created_at)) FILTER (WHERE status='completed'))::int AS seconds
    FROM workflow_runs WHERE created_at>now()-interval '30 days' GROUP BY workflow_id`;
  return json("ok", 200, {
    health,
    canWrite: hasFeature(tier, "automation.builder"),
    stats,
    templates: TEMPLATES,
    workflows: workflows.map((w: { draft: unknown }) => ({ ...w, draft: fromJson(w.draft) })),
    runs: runs.map((r: { state: unknown }) => ({ ...r, state: fromJson(r.state) })),
  });
}

/** Looked up only when the customer asks: repeated requests become candidate automations. */
async function suggestions(tx: SQL) {
  const repeated = await tx`SELECT min(objective) AS objective,count(*)::int AS times FROM missions
    WHERE scope='personal' AND created_at>now()-interval '60 days'
    GROUP BY lower(trim(objective)) HAVING count(*)>=3 ORDER BY count(*) DESC LIMIT 5`;
  return json("ok", 200, { suggestions: repeated });
}

async function save(tx: SQL, who: OperationIdentity, tier: Tier, body: Input, id: string | null) {
  const title = name(body["name"]);
  const draft = body["definition"];
  // Drafts may be incomplete; only publishing requires a valid graph.
  if (!title || !draft || typeof draft !== "object" || !small(draft))
    return json("invalid_workflow", 400);
  if (id) {
    const [row] =
      await tx`UPDATE workflows SET name=${title},draft=${JSON.stringify(draft)}::text::jsonb,updated_at=now()
      WHERE id=${id} RETURNING id`;
    return row ? json("saved", 200, { id, errors: validate(draft) }) : json("not_found", 404);
  }
  const [count] = await tx`SELECT count(*)::int AS n FROM workflows`;
  if (count.n >= studioLimits(tier).workflows) return json("workflow_limit", 409);
  const [row] = await tx`INSERT INTO workflows(customer_id,workspace_id,name,draft)
    VALUES(${who.customer_id},${who.workspace_id},${title},${JSON.stringify(draft)}::text::jsonb) RETURNING id`;
  return json("saved", 201, { id: row.id, errors: validate(draft) });
}

/** Makes one version the live one and arms its trigger. */
async function activate(
  tx: SQL,
  who: OperationIdentity,
  id: string,
  version: number,
  definition: Definition,
) {
  const scheduled = definition.trigger.type === "schedule";
  const next = scheduled ? nextRun(definition.trigger.schedule!, new Date()).toISOString() : null;
  await tx`UPDATE workflows SET active_version=${version},enabled=true,next_at=${next},updated_at=now() WHERE id=${id}`;
  if (definition.trigger.type !== "webhook") return {};
  const [w] = await tx`SELECT hook_nonce FROM workflows WHERE id=${id}`;
  return w.hook_nonce ? {} : rotateHook(tx, who, id);
}

/** The signing secret is shown once and stored sealed to this workflow. */
async function rotateHook(tx: SQL, who: OperationIdentity, id: string) {
  const vault = vaultConfig();
  if (!vault) throw new Error("vault_not_configured");
  const secret = randomSecret();
  const sealed = await seal(vault.raw, { ...who, provider: "hook", version: id }, secret);
  await tx`UPDATE workflows SET hook_nonce=${sealed.nonce},hook_ciphertext=${sealed.ciphertext} WHERE id=${id}`;
  return {
    hookPath: `/v1/studio/hooks/${who.customer_id}/${who.workspace_id}/${id}`,
    hookSecret: secret,
  };
}

async function workflowCommand(
  tx: SQL,
  who: OperationIdentity,
  tier: Tier,
  id: string,
  verb: string,
  body: Input,
) {
  const [w] = await tx`SELECT * FROM workflows WHERE id=${id} FOR UPDATE`;
  if (!w) return json("not_found", 404);
  if (verb === "publish") {
    const draft = fromJson<Definition>(w.draft);
    const errors = validate(draft);
    if (errors.length) return json("invalid_workflow", 400, { errors });
    const [last] =
      await tx`SELECT COALESCE(max(version),0)::int AS v FROM workflow_versions WHERE workflow_id=${id}`;
    // Refuse to publish an event trigger that could never be verified.
    if (draft.trigger.type === "webhook" && !vaultConfig())
      return json("vault_not_configured", 503);
    const version = last.v + 1;
    await tx`INSERT INTO workflow_versions(workflow_id,customer_id,workspace_id,version,definition)
      VALUES(${id},${who.customer_id},${who.workspace_id},${version},${JSON.stringify(draft)}::text::jsonb)`;
    return json("published", 200, { version, ...(await activate(tx, who, id, version, draft)) });
  }
  if (verb === "rollback") {
    const [v] =
      await tx`SELECT definition FROM workflow_versions WHERE workflow_id=${id} AND version=${Number(body["version"]) || 0}`;
    if (!v) return json("not_found", 404);
    const definition = fromJson<Definition>(v.definition);
    await tx`UPDATE workflows SET draft=${JSON.stringify(definition)}::text::jsonb WHERE id=${id}`;
    return json(
      "rolled_back",
      200,
      await activate(tx, who, id, Number(body["version"]), definition),
    );
  }
  if (verb === "disable") {
    await tx`UPDATE workflows SET enabled=false,next_at=NULL WHERE id=${id}`;
    return json("disabled");
  }
  if (verb === "rotate-hook") return json("ok", 200, await rotateHook(tx, who, id));
  if (verb === "delete") {
    await tx`DELETE FROM workflows WHERE id=${id}`;
    return json("deleted");
  }
  if (verb === "run") {
    if (!w.enabled || !w.active_version) return json("not_published", 409);
    const requestId = body["requestId"];
    if (
      typeof requestId !== "string" ||
      !new RegExp(`^${UUID}$`, "i").test(requestId) ||
      !small(body["input"])
    )
      return json("invalid_request", 400);
    if (await overQuota(tx, tier)) return json("daily_run_limit", 429);
    const run = await startRun(tx, who, w as never, "manual:" + requestId, body["input"]);
    return run ? json("queued", 201, { id: run }) : json("duplicate_request", 409);
  }
  return json("not_found", 404);
}

async function overQuota(tx: SQL, tier: Tier) {
  const [today] =
    await tx`SELECT count(*)::int AS n FROM workflow_runs WHERE created_at>now()-interval '1 day'`;
  return today.n >= studioLimits(tier).runsPerDay;
}

async function runCommand(tx: SQL, who: OperationIdentity, id: string, verb: string, body: Input) {
  const [run] =
    await tx`SELECT status,state,lease_expires_at>now() AS busy FROM workflow_runs WHERE id=${id} FOR UPDATE`;
  if (!run) return json("not_found", 404);
  const state = fromJson<States>(run.state);
  const set = async (status: string) => {
    await tx`UPDATE workflow_runs SET status=${status},state=${JSON.stringify(state)}::text::jsonb,
      wake_at=now(),lease_owner=NULL,lease_expires_at=NULL,updated_at=now() WHERE id=${id}`;
    await event(tx, who, id, "run_" + verb);
    return json(status);
  };
  const open = ["queued", "running", "waiting"].includes(run.status);
  if (verb === "pause" && open) return set("paused");
  if (verb === "resume" && run.status === "paused") return set("queued");
  if (verb === "cancel" && (open || run.status === "paused")) return set("cancelled");
  if (verb === "retry" && run.status === "failed") {
    // Completed steps keep their results; only failed ones, and steps skipped after them, redo.
    for (const [node, s] of Object.entries(state))
      if (s.status === "failed" || s.status === "skipped") delete state[node];
    await tx`UPDATE workflow_runs SET generation=generation+1 WHERE id=${id}`;
    return set("queued");
  }
  if ((verb === "approve" || verb === "reject") && run.status !== "paused" && open) {
    // A step that is being executed would overwrite the decision; ask again in a moment.
    if (run.busy) return json("busy", 409);
    const node = body["nodeId"];
    const s = typeof node === "string" ? state[node] : undefined;
    if (!s || s.status !== "waiting" || !s.ref) return json("illegal_state", 409);
    // Bound to the exact text that was shown, and usable once.
    if (body["digest"] !== s.ref) return json("approval_mismatch", 409);
    state[node as string] =
      verb === "approve"
        ? { ...s, status: "completed" }
        : { ...s, status: "failed", error: "rejected" };
    return set("queued");
  }
  return json("illegal_state", 409);
}

/** Cancelling an automation also withdraws what it asked other services to do. */
async function withdraw(db: SQL, who: OperationIdentity, runId: string) {
  const [run] = await scoped(
    db,
    who,
    async (tx) => tx`SELECT state FROM workflow_runs WHERE id=${runId}`,
  );
  for (const s of Object.values(fromJson<States>(run?.state ?? {}))) {
    if (s.status === "completed" || !s.ref || !new RegExp(`^${UUID}$`).test(s.ref)) continue;
    await ask(db, who, actions, `/v1/actions/${s.ref}/cancel`, {});
    await ask(db, who, workforce, `/v1/workforce/missions/${s.ref}/cancel`, {});
  }
}

/** The model only proposes a draft; validation and publication stay with code and the customer. */
async function generate(db: SQL, who: OperationIdentity, tier: Tier, body: Input, call: Complete) {
  const objective = body["objective"];
  if (typeof objective !== "string" || !objective.trim() || objective.length > 2000)
    return json("invalid_request", 400);
  const current = body["definition"];
  if (current !== undefined && !small(current)) return json("invalid_request", 400);
  const result = await call(db, who, tier, {
    requestId: crypto.randomUUID(),
    system: `Design a workflow. Reply with JSON only: {"name":string,"definition":{"schema":1,"trigger":{"type":"manual"|"webhook"|"schedule","schedule":{"at":"HH:MM","timezone":IANA,"days":[0-6]}},"nodes":[{"id":lowercase_id,"type":T,"label":string,"config":{}}],"edges":[{"from":id,"to":id,"when":"success"|"failure"|"true"|"false"}]}}.
Types and config: condition{left:path,op:"eq"|"neq"|"gt"|"lt"|"contains"|"exists",right}; ai{instructions,data}; agent{objective}; approval{message}; notify{message}; wait{minutes}; action{tool:"browser.read",input:{url}}.
Use {{input.field}} and {{steps.id.output}} for data. No loops. No other node types or tools. Put an approval before anything that shares results.`,
    message: current
      ? `Change this workflow:\n${JSON.stringify(current)}\n\nRequest: ${objective}`
      : objective,
    maxInputTokens: 12000,
    maxOutputTokens: 2000,
  });
  if (!result.ok) return json(result.code, 503);
  try {
    const reply = result.text.slice(result.text.indexOf("{"), result.text.lastIndexOf("}") + 1);
    const proposal = JSON.parse(reply);
    const errors = validate(proposal.definition);
    if (errors.length) return json("generation_invalid", 422, { errors });
    return json("ok", 200, {
      name: name(proposal.name) ?? objective.slice(0, 120),
      definition: proposal.definition,
    });
  } catch {
    return json("generation_invalid", 422);
  }
}

export async function studio(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
  call: Complete = complete,
): Promise<Response | null> {
  if (!path.startsWith("/v1/studio")) return null;
  let body: Input = {};
  if (req.method === "POST") {
    const raw: unknown = await req.json().catch(() => null);
    if (!raw || typeof raw !== "object") return json("invalid_request", 400);
    body = raw as Input;
  } else if (req.method !== "GET") return json("method_not_allowed", 405);
  const [w] = await scoped(
    db,
    who,
    async (tx) => tx`SELECT tier,paused FROM workspaces WHERE id=${who.workspace_id}`,
  );
  if (!w?.tier || w.paused) return json("not_authorized", 403);
  const tier = w.tier as Tier;
  const write = req.method === "POST" && path !== "/v1/studio/simulate";
  // Stopping is always allowed, including after a downgrade.
  const stopping = /\/(pause|cancel|disable|delete)$/.test(path);
  if (write && !stopping && !hasFeature(tier, "automation.builder"))
    return json("upgrade_required", 403);
  if (path === "/v1/studio/generate" && req.method === "POST")
    return generate(db, who, tier, body, call);
  if (path === "/v1/studio/simulate" && req.method === "POST") {
    const errors = validate(body["definition"]);
    if (errors.length) return json("invalid_workflow", 400, { errors });
    return json("ok", 200, simulate(body["definition"] as Definition, body["input"] ?? {}));
  }
  const cancel = req.method === "POST" ? route(path, "/runs/:id/cancel") : null;
  if (cancel) {
    const response = await scoped(db, who, async (tx) =>
      runCommand(tx, who, cancel[1]!, "cancel", body),
    );
    if (response.ok) await withdraw(db, who, cancel[1]!);
    return response;
  }
  return scoped(db, who, async (tx) => {
    let m: RegExpExecArray | null;
    if (req.method === "GET") {
      if (path === "/v1/studio") return overview(tx, tier);
      if (path === "/v1/studio/suggestions") return suggestions(tx);
      if ((m = route(path, "/runs/:id"))) {
        const [run] =
          await tx`SELECT id,workflow_id,version,status,state,created_at FROM workflow_runs WHERE id=${m[1]!}`;
        if (!run) return json("not_found", 404);
        const events =
          await tx`SELECT node_id,kind,detail,created_at FROM workflow_events WHERE run_id=${m[1]!} ORDER BY id LIMIT 500`;
        return json("ok", 200, {
          run: { ...run, state: fromJson(run.state) },
          events: events.map((e: { detail: unknown }) => ({ ...e, detail: fromJson(e.detail) })),
        });
      }
      if ((m = route(path, "/workflows/:id/versions"))) {
        const versions =
          await tx`SELECT version,definition,created_at FROM workflow_versions WHERE workflow_id=${m[1]!} ORDER BY version DESC`;
        return json("ok", 200, {
          versions: versions.map((v: { definition: unknown }) => ({
            ...v,
            definition: fromJson(v.definition),
          })),
        });
      }
      return json("not_found", 404);
    }
    if (path === "/v1/studio/workflows") return save(tx, who, tier, body, null);
    if ((m = route(path, "/workflows/:id"))) return save(tx, who, tier, body, m[1]!);
    if ((m = route(path, "/workflows/:id/(publish|rollback|disable|rotate-hook|delete|run)")))
      return workflowCommand(tx, who, tier, m[1]!, m[2]!, body);
    if ((m = route(path, "/runs/:id/(pause|resume|cancel|retry|approve|reject)")))
      return runCommand(tx, who, m[1]!, m[2]!, body);
    return json("not_found", 404);
  });
}

const HOOK = new RegExp(`^/v1/studio/hooks/(${UUID})/(${UUID})/(${UUID})$`, "i");
export const isHook = (path: string) => HOOK.test(path);

/** Unauthenticated by session; authenticated by an HMAC over timestamp, event id and body.
 * Every failure looks the same, so the endpoint reveals nothing about what exists. */
export async function webhook(db: SQL, req: Request, path: string): Promise<Response> {
  const [, customer, workspace, id] = HOOK.exec(path)!;
  const who = { customer_id: customer!, workspace_id: workspace! };
  const denied = json("not_authorized", 401);
  const timestamp = req.headers.get("x-trinity-timestamp") ?? "";
  const eventId = req.headers.get("x-trinity-event") ?? "";
  const signature = req.headers.get("x-trinity-signature") ?? "";
  const raw = await req.text();
  if (req.method !== "POST" || raw.length > 16_000 || !/^[\w-]{1,100}$/.test(eventId))
    return denied;
  if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) <= 300)) return denied;
  const vault = vaultConfig();
  if (!vault) return denied;
  return scoped(db, who, async (tx) => {
    const [w] = await tx`SELECT w.id,w.active_version,w.hook_nonce,w.hook_ciphertext,s.tier,s.paused
      FROM workflows w JOIN workspaces s ON s.id=w.workspace_id
      JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.active_version
      WHERE w.id=${id!} AND w.enabled AND v.definition->'trigger'->>'type'='webhook'`;
    if (!w?.hook_nonce || !w.tier || w.paused || !hasFeature(w.tier as Tier, "automation.builder"))
      return denied;
    const secret = await unseal(
      vault.raw,
      { ...who, provider: "hook", version: w.id },
      w.hook_nonce,
      w.hook_ciphertext,
    );
    const expected = new Bun.CryptoHasher("sha256", secret)
      .update(`${timestamp}.${eventId}.${raw}`)
      .digest("hex");
    if (sha256(expected) !== sha256(signature)) return denied;
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      return json("invalid_payload", 400);
    }
    if (await overQuota(tx, w.tier as Tier)) return json("rate_limited", 429);
    const run = await startRun(tx, who, w as never, "hook:" + eventId, input);
    return json(run ? "accepted" : "duplicate", 202);
  });
}
