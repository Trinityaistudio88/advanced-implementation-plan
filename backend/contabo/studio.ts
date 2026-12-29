import { analyzeGap } from "../../src/domain/capabilities/registry";
import { registry } from "./capabilities";
import type { SQL } from "bun";
import {
  asksOwner,
  dueAt,
  simulate,
  validate,
  type Definition,
  type States,
} from "../../src/domain/workflow/graph";
import { describeSkill, requestedSkill } from "../../src/domain/workflow/skill";
import { TEMPLATES } from "../../src/domain/workflow/templates";
import { hasFeature } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import { sha256 } from "./action-engine";
import { canExecuteStudio, lockWorkspace, overQuota, pluginSkillRevoked, studioLimits } from "./studio-policy";
import { seal, unseal, vaultConfig } from "./connections";
import { complete, scoped, type Complete } from "./gateway";
import { randomSecret } from "./google-oauth";
import type { OperationIdentity } from "./operations";
import { cascade, event, missingInputs, startRun, withdraw } from "./studio-lifecycle";
import { listSkills, studioSkills } from "./studio-skills";
import { remember } from "./memory";
import { trace } from "./studio-trace";
import { lessonRoutes, repair } from "./studio-learning";
import { permitWorkflow } from "./studio-permissions";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    {
      status,
      headers: {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    },
  );
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const route = (path: string, pattern: string) =>
  new RegExp(`^/v1/studio${pattern.replaceAll(":id", `(${UUID})`)}$`, "i").exec(path);
type Input = Record<string, unknown>;

export { studioLimits } from "./studio-policy";

const name = (v: unknown) =>
  typeof v === "string" && v.trim() && v.length <= 120 ? v.trim() : null;
const small = (v: unknown) => JSON.stringify(v ?? {}).length <= 16_000;

async function overview(tx: SQL, canWrite: boolean) {
  const workflows =
    await tx`SELECT id,name,draft,active_version,enabled,next_at,suspended_at,snoozed_until FROM workflows WHERE archived_at IS NULL ORDER BY updated_at DESC`;
  const runs =
    await tx`SELECT r.id,r.workflow_id,r.version,r.status,r.state,r.created_at,r.updated_at,w.name,
      COALESCE((SELECT jsonb_agg(a.node_id) FROM workflow_approvals a WHERE a.run_id=r.id
        AND a.generation=r.generation AND a.version=r.version AND a.status='pending'
        AND a.expires_at>now()),'[]'::jsonb) AS pending_approvals,
      COALESCE((SELECT jsonb_agg(a.node_id) FROM workflow_approvals a WHERE a.run_id=r.id
        AND a.status='pending' AND a.kind='ask'),'[]'::jsonb) AS questions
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
    canWrite,
    stats,
    templates: TEMPLATES,
    skills: await listSkills(tx),
    workflows: workflows.map((w: { draft: unknown }) => ({
      ...w,
      draft: fromJson(w.draft),
    })),
    runs: runs.map((r: { state: unknown; pending_approvals: unknown; questions: unknown }) => ({
      ...r,
      state: fromJson(r.state),
      pending_approvals: fromJson(r.pending_approvals),
      questions: fromJson(r.questions),
    })),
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
      WHERE id=${id} AND archived_at IS NULL RETURNING id`;
    return row ? json("saved", 200, { id, errors: validate(draft) }) : json("not_found", 404);
  }
  const [count] = await tx`SELECT count(*)::int AS n FROM workflows WHERE archived_at IS NULL`;
  if (count.n >= studioLimits(tier).workflows) return json("workflow_limit", 409);
  const [row] = await tx`INSERT INTO workflows(customer_id,workspace_id,name,draft)
    VALUES(${who.customer_id},${who.workspace_id},${title},${JSON.stringify(draft)}::text::jsonb) RETURNING id`;
  return json("saved", 201, { id: row.id, errors: validate(draft) });
}

/** Schedules wait for their slot; a watch takes its baseline reading straight away. */
function firstDue({ trigger }: Definition) {
  if (trigger.type === "schedule")
    return dueAt(trigger.schedule!, new Date())?.toISOString() ?? null;
  return trigger.type === "watch" ? new Date().toISOString() : null;
}

/** Makes one version the live one and arms its trigger. */
async function activate(
  tx: SQL,
  who: OperationIdentity,
  id: string,
  version: number,
  definition: Definition,
) {
  await tx`UPDATE workflows SET active_version=${version},enabled=true,next_at=${firstDue(definition)},
    watch_action=NULL,watch_digest=NULL,watch_failures=0,watch_error=NULL,
    suspended_at=NULL,resumed_at=now(),updated_at=now() WHERE id=${id}`;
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
  const [w] = await tx`SELECT * FROM workflows WHERE id=${id} AND archived_at IS NULL FOR UPDATE`;
  if (!w) return json("not_found", 404);
  if (verb === "publish") {
    const draft = fromJson<Definition>(w.draft);
    const errors = validate(draft);
    if (errors.length) return json("invalid_workflow", 400, { errors });
    if (await pluginSkillRevoked(tx, draft)) return json("plugin_skill_revoked", 409);
    // Nested targets must exist in this workspace; a workflow can never call itself.
    const references = [
      ...draft.nodes
        .filter((n) => n.type === "workflow" || n.type === "each")
        .map((n) => [n.id, String(n.config["workflowId"])] as const),
      ...(draft.onFailure ? [["failure", draft.onFailure] as const] : []),
      ...(draft.trigger.type === "after"
        ? [["trigger", draft.trigger.after!.workflowId] as const]
        : []),
    ];
    for (const [where, target] of references) {
      const [found] =
        await tx`SELECT id FROM workflows WHERE id=${target} AND id<>${id} AND archived_at IS NULL`;
      if (!found) return json("invalid_workflow", 400, { errors: [`${where}:workflow_required`] });
    }
    const [last] =
      await tx`SELECT COALESCE(max(version),0)::int AS v FROM workflow_versions WHERE workflow_id=${id}`;
    if (draft.trigger.type === "schedule" && !firstDue(draft))
      return json("invalid_workflow", 400, { errors: ["trigger:date_in_past"] });
    // Refuse to publish an event trigger that could never be verified.
    if (draft.trigger.type === "webhook" && !vaultConfig())
      return json("vault_not_configured", 503);
    const version = last.v + 1;
    await tx`INSERT INTO workflow_versions(workflow_id,customer_id,workspace_id,version,definition)
      VALUES(${id},${who.customer_id},${who.workspace_id},${version},${JSON.stringify(draft)}::text::jsonb)`;
    return json("published", 200, {
      version,
      ...(await activate(tx, who, id, version, draft)),
    });
  }
  if (verb === "rollback") {
    const [v] =
      await tx`SELECT definition FROM workflow_versions WHERE workflow_id=${id} AND version=${Number(body["version"]) || 0}`;
    if (!v) return json("not_found", 404);
    const definition = fromJson<Definition>(v.definition);
    if (await pluginSkillRevoked(tx, definition)) return json("plugin_skill_revoked", 409);
    await tx`UPDATE workflows SET draft=${JSON.stringify(definition)}::text::jsonb WHERE id=${id}`;
    return json(
      "rolled_back",
      200,
      await activate(tx, who, id, Number(body["version"]), definition),
    );
  }
  if (verb === "snooze") {
    // null resumes at once; a date pauses automatic triggers until then.
    const until = body["until"] === null ? null : new Date(String(body["until"]));
    const ahead = until ? until.getTime() - Date.now() : 0;
    if (until && !(ahead > 0 && ahead <= 366 * 86_400_000)) return json("invalid_date", 400);
    if (!w.active_version) return json("not_published", 409);
    const [v] = await tx`SELECT definition FROM workflow_versions
      WHERE workflow_id=${id} AND version=${w.active_version}`;
    const { trigger } = fromJson<Definition>(v.definition);
    const next =
      trigger.type === "schedule"
        ? (dueAt(trigger.schedule!, until ?? new Date())?.toISOString() ?? null)
        : w.next_at;
    await tx`UPDATE workflows SET snoozed_until=${until?.toISOString() ?? null},next_at=${next},
      updated_at=now() WHERE id=${id}`;
    return json(until ? "snoozed" : "resumed");
  }
  if (verb === "disable") {
    await tx`UPDATE workflows SET enabled=false,next_at=NULL WHERE id=${id}`;
    const runs = await tx`UPDATE workflow_runs SET status='paused',lease_owner=NULL,
      lease_expires_at=NULL,updated_at=now() WHERE workflow_id=${id}
      AND status IN ('queued','running','waiting') RETURNING id`;
    for (const run of runs) {
      await event(tx, who, run.id, "workflow_disabled");
      await cascade(tx, who, run.id, "pause");
    }
    return json("disabled");
  }
  if (verb === "resume-triggers") {
    if (!w.suspended_at) return json("illegal_state", 409);
    const [v] = await tx`SELECT definition FROM workflow_versions
      WHERE workflow_id=${id} AND version=${w.active_version}`;
    const { trigger } = fromJson<Definition>(v.definition);
    await tx`UPDATE workflows SET suspended_at=NULL,resumed_at=now(),watch_action=NULL,
      watch_failures=0,next_at=${firstDue({ trigger } as Definition)} WHERE id=${id}`;
    return json("resumed");
  }
  if (verb === "rotate-hook") return json("ok", 200, await rotateHook(tx, who, id));
  if (verb === "delete") {
    // Archive instead of cascading away evidence and potentially orphaning delegated jobs.
    await tx`UPDATE workflows SET archived_at=now(),enabled=false,next_at=NULL WHERE id=${id}`;
    const runs = await tx`UPDATE workflow_runs SET status='cancelled',lease_owner=NULL,
      lease_expires_at=NULL,updated_at=now() WHERE workflow_id=${id}
      AND status IN ('queued','running','waiting','paused') RETURNING id`;
    for (const run of runs) {
      await event(tx, who, run.id, "workflow_archived");
    }
    const history = await tx`SELECT id FROM workflow_runs WHERE workflow_id=${id}`;
    for (const run of history) {
      await withdraw(tx, who, run.id);
      await cascade(tx, who, run.id, "cancel");
    }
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
    const [published] = await tx`SELECT definition FROM workflow_versions
      WHERE workflow_id=${id} AND version=${w.active_version}`;
    if (published && (await pluginSkillRevoked(tx, published.definition)))
      return json("plugin_skill_revoked", 409);
    const missing = await missingInputs(tx, w as never, body["input"]);
    if (missing.length) return json("invalid_input", 400, { missing });
    if (await overQuota(tx, tier)) return json("daily_run_limit", 429);
    const run = await startRun(tx, who, w as never, "manual:" + requestId, body["input"]);
    return run ? json("queued", 201, { id: run }) : json("duplicate_request", 409);
  }
  return json("not_found", 404);
}

async function runCommand(tx: SQL, who: OperationIdentity, id: string, verb: string, body: Input) {
  const [run] =
    await tx`SELECT r.status,r.state,r.generation,r.version,v.definition,w.enabled,w.archived_at,
      r.lease_expires_at>now() AS busy FROM workflow_runs r
      JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version
      JOIN workflows w ON w.id=r.workflow_id WHERE r.id=${id} FOR UPDATE OF r`;
  if (!run) return json("not_found", 404);
  if (["resume", "retry", "approve", "answer"].includes(verb) &&
      (await pluginSkillRevoked(tx, run.definition))) return json("plugin_skill_revoked", 409);
  const state = fromJson<States>(run.state);
  const set = async (status: string) => {
    await tx`UPDATE workflow_runs SET status=${status},state=${JSON.stringify(state)}::text::jsonb,
      wake_at=date_trunc('milliseconds',clock_timestamp()),lease_owner=NULL,lease_expires_at=NULL,updated_at=now() WHERE id=${id}`;
    await event(tx, who, id, "run_" + verb);
    return json(status);
  };
  const open = ["queued", "running", "waiting"].includes(run.status);
  if (verb === "pause" && open) {
    const result = await set("paused");
    await cascade(tx, who, id, "pause");
    return result;
  }
  if (verb === "resume" && run.status === "paused") {
    if (!run.enabled || run.archived_at) return json("workflow_disabled", 409);
    const result = await set("queued");
    await cascade(tx, who, id, "resume");
    return result;
  }
  if (verb === "cancel" && (open || run.status === "paused" || run.status === "failed")) {
    const result = await set("cancelled");
    await withdraw(tx, who, id);
    await cascade(tx, who, id, "cancel");
    return result;
  }
  if (verb === "retry" && run.status === "failed") {
    if (!run.enabled || run.archived_at) return json("workflow_disabled", 409);
    // Unknown or previously delegated effects must be reconciled, not repeated.
    const [uncertain] = await tx`SELECT 1 FROM workflow_invocations
      WHERE run_id=${id} AND status='uncertain' LIMIT 1`;
    if (
      uncertain ||
      Object.values(state).some(
        (s) =>
          s.error === "reconciliation_required" ||
          s.error === "child_outcome_unresolved" ||
          (s.status === "failed" && !!s.ref),
      )
    )
      return json("reconciliation_required", 409);
    // Completed steps keep their results; only failed ones, and steps skipped after them, redo.
    for (const [node, s] of Object.entries(state))
      if (s.status === "failed" || s.status === "skipped") delete state[node];
    await tx`UPDATE workflow_runs SET generation=generation+1 WHERE id=${id}`;
    return set("queued");
  }
  if (["approve", "reject", "answer"].includes(verb) && run.status !== "paused" && open) {
    // A step that is being executed would overwrite the decision; ask again in a moment.
    if (run.busy) return json("busy", 409);
    const node = body["nodeId"];
    const definition = fromJson<Definition>(run.definition);
    const step = definition.nodes.find((n) => n.id === node);
    // A question takes an answer, everything else a yes; either can be refused.
    if (!step || !asksOwner(step) || verb === (step.type === "ask" ? "approve" : "answer"))
      return json("illegal_state", 409);
    const answer = typeof body["text"] === "string" ? body["text"].trim() : "";
    if (verb === "answer" && (!answer || answer.length > 2000)) return json("invalid_answer", 400);
    const s = typeof node === "string" ? state[node] : undefined;
    if (!s || s.status !== "waiting" || !s.ref) return json("illegal_state", 409);
    // Bound to the exact text that was shown, and usable once.
    if (body["digest"] !== s.ref) return json("approval_mismatch", 409);
    const [approval] = await tx`UPDATE workflow_approvals
      SET status=${verb === "reject" ? "rejected" : "approved"},decided_at=now()
      WHERE run_id=${id} AND node_id=${String(node)} AND generation=${run.generation}
      AND version=${run.version} AND digest=${s.ref} AND status='pending'
      AND expires_at>now() RETURNING digest`;
    if (!approval) return json("approval_expired_or_unavailable", 409);
    // Exactly the text that was shown is what gets remembered.
    if (verb === "approve" && step.type === "remember") await remember(tx, who, String(s.output));
    state[node as string] =
      verb === "reject"
        ? { ...s, status: "failed", error: "rejected" }
        : { ...s, status: "completed", ...(verb === "answer" ? { output: answer } : {}) };
    return set("queued");
  }
  return json("illegal_state", 409);
}

/** The model only proposes a draft; validation and publication stay with code and the customer. */
async function generate(db: SQL, who: OperationIdentity, tier: Tier, body: Input, call: Complete) {
  const objective = body["objective"];
  if (typeof objective !== "string" || !objective.trim() || objective.length > 2000)
    return json("invalid_request", 400);
  const current = body["definition"];
  if (current !== undefined && !small(current)) return json("invalid_request", 400);
  // Steps the owner did or described by hand, to be turned into an automation.
  const shown = body["demonstration"] === true;
  if (current === undefined) {
    // Asking for a saved skill by name needs no model: it becomes a draft to review and publish.
    const saved: { id: string; name: string; version: number }[] = await scoped(
      db,
      who,
      listSkills,
    );
    const skill = requestedSkill(objective, saved);
    if (skill)
      return scoped(db, who, async (tx) => {
        const [row] = await tx`SELECT definition FROM workflow_skill_versions
          WHERE skill_id=${skill.id} AND version=${skill.version}`;
        const definition = fromJson<Definition>(row.definition);
        return json("ok", 200, { name: skill.name, definition, skillId: skill.id });
      });
  }
  const result = await call(db, who, tier, {
    requestId: crypto.randomUUID(),
    system: `Design a workflow. Reply with JSON only: {"name":string,"definition":{"schema":1,"trigger":{"type":"manual"|"webhook"|"schedule","schedule":{"at":"HH:MM","timezone":IANA,"days":[0-6]}},"nodes":[{"id":lowercase_id,"type":T,"label":string,"config":{}}],"edges":[{"from":id,"to":id,"when":"success"|"failure"|"true"|"false"}]}}.
Types and config: recall{query}; condition{left:path,op:"eq"|"neq"|"gt"|"lt"|"contains"|"exists",right}; ai{instructions,data}; agent{objective}; approval{message}; ask{message} (a question whose typed answer is the output); remember{content}; verify{left,op,right} (fails the run when false); format{template}; notify{message}; wait{minutes}; action{tool:"browser.read",input:{url}}; each{items:"{{steps.id.output}}",workflowId} and workflow{workflowId} only when the request names an existing automation id.
Use {{input.field}} and {{steps.id.output}} for data. No loops. No other node types or tools. Put an approval before anything that shares results.`,
    message: shown
      ? `The request lists steps a person performed. Add to your JSON "observed":[ids of nodes that correspond to a listed step]. Every other node is your own inference.\n\nSteps:\n${objective}`
      : current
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
    const definition = proposal.definition as Definition;
    const observed: unknown[] = Array.isArray(proposal.observed) ? proposal.observed : [];
    const sample = simulate(definition, {});
    // What the owner reviews before anything is saved or published.
    const needs = await scoped(db, who, async (tx) => analyzeGap(objective, await registry(tx)));
    return json("ok", 200, {
      name: name(proposal.name) ?? objective.slice(0, 120),
      definition,
      review: {
        manifest: describeSkill(definition),
        needs,
        dryRun: { outcome: sample.outcome, steps: sample.trace.length },
        ...(shown
          ? { inferred: definition.nodes.map((n) => n.id).filter((id) => !observed.includes(id)) }
          : {}),
      },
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
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return json("invalid_request", 400);
    body = raw as Input;
  } else if (req.method !== "GET") return json("method_not_allowed", 405);
  const write = req.method === "POST" && path !== "/v1/studio/simulate";
  const stopping = req.method === "POST" && /\/(pause|cancel|disable|delete|archive)$/.test(path);
  if (path === "/v1/studio/generate" && req.method === "POST") {
    const w = await scoped(db, who, (tx) => lockWorkspace(tx, who));
    if (!canExecuteStudio(w)) return json("not_authorized", 403);
    return generate(db, who, w!.tier!, body, call);
  }
  const fix = req.method === "POST" && /^\/v1\/studio\/runs\/([0-9a-f-]{36})\/repair$/.exec(path);
  if (fix) {
    const w = await scoped(db, who, (tx) => lockWorkspace(tx, who));
    if (!canExecuteStudio(w)) return json("not_authorized", 403);
    return repair(db, who, w!.tier!, fix[1]!, call);
  }
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w) return json("not_authorized", 403);
    // Readback and safety commands remain accessible to the authenticated owner.
    if (write && !stopping && !canExecuteStudio(w))
      return json(w.paused || !w.tier ? "not_authorized" : "upgrade_required", 403);
    const tier = w.tier ?? "essential";
    if (path === "/v1/studio/simulate" && req.method === "POST") {
      const errors = validate(body["definition"]);
      if (errors.length) return json("invalid_workflow", 400, { errors });
      const definition = body["definition"] as Definition;
      const samples = body["samples"] ?? {};
      const failures = body["failures"] ?? [];
      if (
        !small(body["input"]) ||
        !small(samples) ||
        !samples ||
        typeof samples !== "object" ||
        Array.isArray(samples) ||
        !Array.isArray(failures) ||
        failures.length > definition.nodes.length ||
        failures.some(
          (id) => typeof id !== "string" || !definition.nodes.some((n) => n.id === id),
        ) ||
        Object.keys(samples).some((id) => !definition.nodes.some((n) => n.id === id))
      )
        return json("invalid_simulation", 400);
      return json(
        "ok",
        200,
        simulate(definition, body["input"] ?? {}, samples as Record<string, unknown>, failures),
      );
    }
    const skillResponse = await studioSkills(tx, who, tier, req.method, path, body);
    if (skillResponse) return skillResponse;
    const lesson = await lessonRoutes(tx, who, req.method, path, body);
    if (lesson) return lesson;
    const permit = /^\/v1\/studio\/workflows\/([0-9a-f-]{36})\/authorize$/.exec(path);
    if (permit && req.method === "POST") return permitWorkflow(tx, who, permit[1]!, body);
    let m: RegExpExecArray | null;
    if (req.method === "GET") {
      if (path === "/v1/studio") return overview(tx, canExecuteStudio(w));
      if (path === "/v1/studio/suggestions") return suggestions(tx);
      if ((m = route(path, "/runs/:id/trace"))) {
        const found = await trace(tx, m[1]!);
        return found ? json("ok", 200, found) : json("not_found", 404);
      }
      if ((m = route(path, "/runs/:id"))) {
        const [run] =
          await tx`SELECT id,workflow_id,version,status,state,created_at FROM workflow_runs WHERE id=${m[1]!}`;
        if (!run) return json("not_found", 404);
        const events =
          await tx`SELECT node_id,kind,detail,created_at FROM workflow_events WHERE run_id=${m[1]!} ORDER BY id LIMIT 500`;
        const invocations = await tx`SELECT node_id,generation,attempt,kind,status,
          reserved_tokens,actual_tokens,created_at,updated_at FROM workflow_invocations
          WHERE run_id=${m[1]!} ORDER BY created_at`;
        const approvals = await tx`SELECT node_id,generation,version,status,
          expires_at,decided_at FROM workflow_approvals WHERE run_id=${m[1]!} ORDER BY created_at`;
        return json("ok", 200, {
          run: { ...run, state: fromJson(run.state) },
          invocations,
          approvals,
          events: events.map((e: { detail: unknown }) => ({
            ...e,
            detail: fromJson(e.detail),
          })),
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
    if (
      (m = route(
        path,
        "/workflows/:id/(publish|rollback|disable|resume-triggers|rotate-hook|delete|run|snooze)",
      ))
    )
      return workflowCommand(tx, who, tier, m[1]!, m[2]!, body);
    if ((m = route(path, "/runs/:id/(pause|resume|cancel|retry|approve|reject|answer)")))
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
  const raw = await req.text();
  const github = req.headers.get("x-hub-signature-256");
  const timestamp = req.headers.get("x-trinity-timestamp") ?? "";
  // GitHub does not sign its delivery id, so replays are recognised by the signed body itself.
  const eventId = github ? sha256(raw) : (req.headers.get("x-trinity-event") ?? "");
  const signature = github ?? req.headers.get("x-trinity-signature") ?? "";
  const limit = github ? 100_000 : 16_000;
  if (req.method !== "POST" || raw.length > limit || !/^[\w-]{1,100}$/.test(eventId)) return denied;
  if (!github && !(Math.abs(Date.now() / 1000 - Number(timestamp)) <= 300)) return denied;
  const vault = vaultConfig();
  if (!vault) return denied;
  return scoped(db, who, async (tx) => {
    const locked = await lockWorkspace(tx, who);
    if (!canExecuteStudio(locked)) return denied;
    const [w] =
      await tx`SELECT w.id,w.active_version,w.hook_nonce,w.hook_ciphertext,w.suspended_at,s.tier,s.paused,
      v.definition->'trigger'->>'source' AS source,w.snoozed_until>now() AS snoozed
      FROM workflows w JOIN workspaces s ON s.id=w.workspace_id
      JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.active_version
      WHERE w.id=${id!} AND w.enabled AND w.archived_at IS NULL AND v.definition->'trigger'->>'type'='webhook'`;
    if (!w?.hook_nonce || !w.tier || w.paused || !hasFeature(w.tier as Tier, "automation.builder"))
      return denied;
    const secret = await unseal(
      vault.raw,
      { ...who, provider: "hook", version: w.id },
      w.hook_nonce,
      w.hook_ciphertext,
    );
    // Each automation accepts exactly one signature format, chosen when it was published.
    if ((w.source === "github") !== !!github) return denied;
    const mac = new Bun.CryptoHasher("sha256", secret)
      .update(github ? raw : `${timestamp}.${eventId}.${raw}`)
      .digest("hex");
    const expected = github ? "sha256=" + mac : mac;
    if (sha256(expected) !== sha256(signature)) return denied;
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      return json("invalid_payload", 400);
    }
    // Only a verified sender learns this, so it can redeliver after the owner resumes.
    if (w.suspended_at || w.snoozed) return json("suspended", 503);
    if (await overQuota(tx, w.tier as Tier)) return json("rate_limited", 429);
    if (github)
      input = {
        event: req.headers.get("x-github-event") ?? "",
        text: JSON.stringify(input).slice(0, 8000),
      };
    const missing = await missingInputs(tx, w as never, input);
    if (missing.length) return json("invalid_input", 400, { missing });
    const run = await startRun(tx, who, w as never, "hook:" + eventId, input);
    return json(run ? "accepted" : "duplicate", 202);
  });
}
