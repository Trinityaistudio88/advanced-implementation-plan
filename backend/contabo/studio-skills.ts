import type { SQL } from "bun";
import type { Tier } from "../../src/domain/types";
import { insert } from "../../src/domain/workflow/edit";
import { validate, type Definition, type States } from "../../src/domain/workflow/graph";
import {
  describeSkill,
  failedExamples,
  parseBundle,
  parseExamples,
  SKILL_LIMITS,
  type SkillExample,
} from "../../src/domain/workflow/skill";
import {
  assurance,
  improvementProblems,
  regressionChanges,
} from "../../src/domain/workflow/skill-assurance";
import { activeSkill, bindSkillMemory, saveSkillMemory } from "./skill-memory";
import { proposeRollback, type VersionRuns } from "../../src/domain/workflow/skill-metrics";
import { sha256 } from "./action-engine";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const fromJson = <T>(value: unknown): T =>
  (typeof value === "string" ? JSON.parse(value) : value) as T;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const route = new RegExp(
  `^/v1/studio/skills/(${UUID})(?:/(versions|compile|archive|metrics|rollback|assurance|memory|memory-delete|benchmarks))?$`,
  "i",
);
const sized = (value: unknown) => JSON.stringify(value ?? null).length <= 16000;

export async function listSkills(tx: SQL) {
  const skills =
    await tx`SELECT s.id,s.name,s.description,s.created_at,l.version,l.definition,l.examples,r.state,
      (SELECT jsonb_agg(v.version ORDER BY v.version DESC) FROM workflow_skill_versions v WHERE v.skill_id=s.id) AS versions
      FROM workflow_skills s
      JOIN LATERAL (SELECT version,definition,examples,source_run_id FROM workflow_skill_versions v
        WHERE v.skill_id=s.id ORDER BY v.version DESC LIMIT 1) l ON true
      LEFT JOIN workflow_runs r ON r.id=l.source_run_id
      WHERE s.archived_at IS NULL ORDER BY s.created_at DESC`;
  return skills.map(
    ({
      definition,
      state,
      versions,
      examples,
      ...s
    }: {
      examples: unknown;
      definition: unknown;
      state: unknown;
      versions: unknown;
    }) => ({
      ...s,
      versions: fromJson(versions),
      examples: fromJson<SkillExample[]>(examples),
      manifest: describeSkill(fromJson<Definition>(definition)),
      // Measured on the run the latest version was saved from; null when it was not saved from one.
      provenTokens: state
        ? Object.values(fromJson<States>(state)).reduce((sum, n) => sum + (n.tokens ?? 0), 0)
        : null,
    }),
  );
}

/** The exact published steps of a run that succeeded, not whatever the draft says now. */
async function provenRun(tx: SQL, runId: unknown) {
  if (typeof runId !== "string" || !new RegExp(`^${UUID}$`, "i").test(runId)) return null;
  const [row] = await tx`SELECT r.id,v.definition FROM workflow_runs r
    JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version
    WHERE r.id=${runId} AND r.status='completed'`;
  return row ? { id: row.id as string, definition: fromJson<Definition>(row.definition) } : null;
}

/** All mutations happen inside Studio's existing tenant transaction and workspace lock.
 * A skill is compiled into a reviewed draft; no skill can run independently or bypass publish. */
export async function studioSkills(
  tx: SQL,
  who: OperationIdentity,
  tier: Tier,
  method: string,
  path: string,
  body: Record<string, unknown>,
  packageId?: string,
): Promise<Response | null> {
  if (!path.startsWith("/v1/studio/skills")) return null;
  if (path === "/v1/studio/skills" && method === "GET") {
    return json("ok", 200, { skills: await listSkills(tx) });
  }
  if (path === "/v1/studio/skills/suggestions" && method === "GET") {
    const rows = await tx`SELECT r.workflow_id,r.version,max(r.id::text) AS run_id,
      count(*)::int AS completed,w.name FROM workflow_runs r
      JOIN workflows w ON w.id=r.workflow_id
      WHERE r.status='completed' AND w.archived_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM workflow_skill_versions sv JOIN workflow_runs sr ON sr.id=sv.source_run_id
        WHERE sr.workflow_id=r.workflow_id AND sr.version=r.version)
      GROUP BY r.workflow_id,r.version,w.name HAVING count(*)>=3
      ORDER BY count(*) DESC LIMIT 10`;
    return json("ok", 200, { suggestions: rows, automatic: false });
  }
  const match = route.exec(path);
  const id = match?.[1];
  const verb = match?.[2];
  if (id && verb === "benchmarks" && method === "GET") {
    if (!(await activeSkill(tx, id))) return json("not_found", 404);
    const reports =
      await tx`SELECT id,version,status,report,created_at FROM workflow_skill_benchmarks WHERE skill_id=${id} ORDER BY created_at DESC LIMIT 20`;
    return json("ok", 200, { reports });
  }
  if (id && verb === "assurance" && method === "GET") {
    const [row] = await tx`SELECT v.definition,v.examples,v.version FROM workflow_skill_versions v
      JOIN workflow_skills s ON s.id=v.skill_id WHERE s.id=${id} AND s.archived_at IS NULL
      ORDER BY v.version DESC LIMIT 1`;
    if (!row) return json("not_found", 404);
    const d = fromJson<Definition>(row.definition);
    const examples = fromJson<SkillExample[]>(row.examples);
    return json("ok", 200, {
      version: row.version,
      ...assurance(d, examples.length),
      examplesFailed: failedExamples(d, examples),
    });
  }
  if (id && (verb === "memory" || verb === "memory-delete")) {
    if (!(await activeSkill(tx, id))) return json("not_found", 404);
    if (method === "GET" && verb === "memory") {
      const notes =
        await tx`SELECT id,content,created_at FROM workflow_skill_memory WHERE skill_id=${id}
        ORDER BY created_at DESC LIMIT 100`;
      return json("ok", 200, { notes });
    }
    if (method === "POST" && verb === "memory") {
      const content = body["content"];
      if (
        body["consent"] !== true ||
        typeof content !== "string" ||
        !content.trim() ||
        content.length > 4000
      )
        return json("consent_or_content_required", 400);
      return (await saveSkillMemory(tx, who, id, content.trim()))
        ? json("saved", 201)
        : json("skill_memory_limit", 409);
    }
    if (method === "POST" && verb === "memory-delete") {
      const noteId = body["id"];
      if (typeof noteId !== "string" || !new RegExp(`^${UUID}$`, "i").test(noteId))
        return json("invalid_id", 400);
      const [row] =
        await tx`DELETE FROM workflow_skill_memory WHERE skill_id=${id} AND id=${noteId} RETURNING id`;
      return row ? json("deleted") : json("not_found", 404);
    }
    return json("not_found", 404);
  }
  if (method === "GET" && id && verb === "versions") {
    const [skill] =
      await tx`SELECT id,name,description,archived_at FROM workflow_skills WHERE id=${id}`;
    if (!skill) return json("not_found", 404);
    const versions =
      await tx`SELECT version,definition,examples,digest,created_at FROM workflow_skill_versions
      WHERE skill_id=${id} ORDER BY version DESC`;
    return json("ok", 200, {
      skill,
      versions: versions.map((v: { definition: unknown; examples: unknown }) => ({
        ...v,
        examples: fromJson(v.examples),
        definition: fromJson(v.definition),
      })),
    });
  }
  if (method === "GET" && id && verb === "metrics") {
    // Measured from runs of automations whose published steps include this skill.
    const rows: VersionRuns[] = await tx`SELECT (s->>'version')::int AS version,
        count(*) FILTER (WHERE r.status='completed')::int AS completed,
        count(*) FILTER (WHERE r.status='failed')::int AS failed,
        round(avg(extract(epoch FROM r.updated_at-r.created_at)) FILTER (WHERE r.status='completed'))::int AS seconds,
        round(avg((SELECT sum(COALESCE((n.value->>'tokens')::int,0)) FROM jsonb_each(r.state) n))
          FILTER (WHERE r.status='completed'))::int AS tokens
      FROM workflow_runs r
      JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(v.definition->'skills','[]'::jsonb)) s
      WHERE s->>'id'=${id} GROUP BY 1 ORDER BY 1 DESC`;
    const [skill] = await tx`SELECT id FROM workflow_skills WHERE id=${id} AND archived_at IS NULL`;
    if (!skill) return json("not_found", 404);
    // These are workflow-level observations, not isolated causal skill measurements.
    const models = await tx`SELECT i.model, count(*)::int AS calls,
      count(*) FILTER (WHERE i.status='settled')::int AS settled,
      round(avg(wi.actual_tokens) FILTER (WHERE i.status='settled'))::int AS tokens,
      round(avg(extract(epoch FROM wi.updated_at-wi.created_at)) FILTER (WHERE i.status='settled'))::int AS seconds,
      (sum(i.cost_micros) FILTER (WHERE i.status='settled' AND i.cost_micros IS NOT NULL))::text AS cost_micros,
      count(i.cost_micros) FILTER (WHERE i.status='settled')::int AS priced_calls
      FROM workflow_runs r JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version
      JOIN workflow_invocations wi ON wi.run_id=r.id AND wi.kind='ai'
      JOIN inference_runs i ON i.request_id=wi.request_id
      WHERE v.definition @> jsonb_build_object('skills',jsonb_build_array(jsonb_build_object('id',${id}::text)))
        AND i.status<>'released' GROUP BY i.model ORDER BY calls DESC`;
    const definitions =
      await tx`SELECT version,definition,examples FROM workflow_skill_versions WHERE skill_id=${id} ORDER BY version DESC`;
    const fixtures = definitions.length ? fromJson<SkillExample[]>(definitions[0].examples) : [];
    const exampleBenchmarks = definitions.map((v: { version: number; definition: unknown }) => {
      const failed = failedExamples(fromJson<Definition>(v.definition), fixtures);
      return {
        version: v.version,
        evaluated: fixtures.length,
        passed: fixtures.length - failed.length,
        failed,
      };
    });
    return json("ok", 200, {
      exampleBenchmarks,
      versions: rows,
      rollbackTo: proposeRollback(rows),
      models,
      attribution: "whole_workflow",
      accuracy: "not_measured",
    });
  }
  if (method !== "POST") return json("not_found", 404);
  if (id && verb === "archive") {
    const [row] = await tx`UPDATE workflow_skills SET archived_at=now() WHERE id=${id}
      AND archived_at IS NULL RETURNING id`;
    return row ? json("archived") : json("not_found", 404);
  }
  if (id && verb === "compile") {
    const version = body["version"];
    if (
      typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      version > 2147483647
    )
      return json("invalid_version", 400);
    const [row] = await tx`SELECT v.definition,v.digest FROM workflow_skill_versions v
      JOIN workflow_skills s ON s.id=v.skill_id WHERE s.id=${id} AND s.archived_at IS NULL
      AND v.version=${version}`;
    if (!row) return json("not_found", 404);
    const block = bindSkillMemory(fromJson<Definition>(row.definition), id);
    const target = body["definition"] as Definition;
    const after = body["after"];
    if (
      !sized(target) ||
      !target ||
      target.schema !== 1 ||
      !Array.isArray(target.nodes) ||
      !Array.isArray(target.edges) ||
      (after !== undefined && typeof after !== "string")
    )
      return json("invalid_workflow", 400);
    const errors = validate(target);
    if (
      errors.length &&
      !(
        target.nodes.length === 0 &&
        target.edges.length === 0 &&
        errors.length === 1 &&
        errors[0] === "node_count"
      )
    )
      return json("invalid_workflow", 400, { errors });
    const result = insert(target, block, after as string | undefined);
    if (result === target) return json("compile_limit_or_invalid_anchor", 409);
    const compiledErrors = validate(result);
    if (compiledErrors.length || !sized(result))
      return json("compile_invalid", 400, { errors: compiledErrors });
    const pinned = result.skills?.find((s) => s.id === id);
    if (pinned && pinned.version !== version) return json("skill_version_conflict", 409);
    const skills = [...(result.skills ?? []).filter((s) => s.id !== id), { id, version }];
    return json("compiled", 200, {
      definition: { ...result, skills },
      skillId: id,
      version,
      digest: row.digest,
    });
  }
  if (!(path === "/v1/studio/skills" || (id && ["versions", "rollback"].includes(verb ?? ""))))
    return json("not_found", 404);
  // Three sources, one path: the draft on screen, a successful run, or an imported file.
  let { name, description = "", definition: source } = body;
  let runId: string | null = null;
  let examples = body["examples"];
  if (body["bundle"] !== undefined) {
    const bundle = parseBundle(body["bundle"]);
    if (!bundle) return json("invalid_skill_file", 400);
    ({ name, description = "", definition: source } = bundle);
    examples = bundle.examples;
  } else if (body["runId"] !== undefined) {
    const run = await provenRun(tx, body["runId"]);
    if (!run) return json("run_not_successful", 409);
    ({ id: runId, definition: source } = run);
  }
  // A new version keeps the previous steps and examples unless the request replaces them.
  const [previous] = id
    ? await tx`SELECT definition,examples,version FROM workflow_skill_versions WHERE skill_id=${id}
        ORDER BY version DESC LIMIT 1`
    : [];
  if (previous) source ??= fromJson(previous.definition);
  if (id && verb === "rollback") {
    const version = body["version"];
    if (
      !previous ||
      body["expectedVersion"] !== previous.version ||
      body["confirm"] !== true ||
      typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      version >= previous.version
    )
      return json("invalid_or_stale_rollback", 409);
    const [old] =
      await tx`SELECT definition FROM workflow_skill_versions WHERE skill_id=${id} AND version=${version}`;
    if (!old) return json("not_found", 404);
    source = fromJson(old.definition);
    examples = fromJson(previous.examples);
  }
  if (previous && body["basedOn"] !== undefined) examples = fromJson(previous.examples);
  const tested = parseExamples(examples ?? (previous ? fromJson(previous.examples) : []));
  if (!tested || !sized(tested)) return json("invalid_examples", 400);
  if (!sized(source)) return json("invalid_workflow", 400);
  const errors = validate(source);
  if (errors.length) return json("invalid_workflow", 400, { errors });
  // Triggers belong to the host workflow. Reusable content can never carry a webhook or schedule.
  const definition: Definition = { ...(source as Definition), trigger: { type: "manual" } };
  if (previous && (body["basedOn"] !== undefined || verb === "rollback")) {
    if (body["basedOn"] !== undefined && body["basedOn"] !== previous.version)
      return json("stale_skill_proposal", 409);
    const baseline = fromJson<Definition>(previous.definition);
    const violations = improvementProblems(baseline, definition);
    if (violations.length) return json("new_permissions_required", 409, { violations });
    const regressions = regressionChanges(baseline, definition);
    if (regressions.length) return json("skill_tests_failed", 409, { failed: regressions });
    const savedTests = failedExamples(definition, fromJson<SkillExample[]>(previous.examples));
    if (savedTests.length) return json("skill_tests_failed", 409, { failed: savedTests });
  }
  const failed = failedExamples(definition, tested);
  if (failed.length) return json("skill_tests_failed", 409, { failed });
  const serialized = JSON.stringify(definition);
  // Without examples the digest is that of the steps alone, as before they existed.
  const digest = sha256(tested.length ? serialized + JSON.stringify(tested) : serialized);
  let skillId = id;
  if (!skillId) {
    if (typeof name !== "string" || !name.trim() || name.trim().length > SKILL_LIMITS.name)
      return json("invalid_name", 400);
    if (typeof description !== "string" || description.length > SKILL_LIMITS.description)
      return json("invalid_description", 400);
    const [count] =
      await tx`SELECT count(*)::int AS n FROM workflow_skills WHERE archived_at IS NULL`;
    if (count.n >= (tier === "omni" ? 100 : 20)) return json("skill_limit", 409);
    const [duplicate] =
      await tx`SELECT id FROM workflow_skills WHERE lower(name)=lower(${name.trim()})
      AND archived_at IS NULL`;
    if (duplicate) return json("duplicate_skill_name", 409, { id: duplicate.id });
    const [skill] = await tx`INSERT INTO workflow_skills(customer_id,workspace_id,name,description)
      VALUES(${who.customer_id},${who.workspace_id},${name.trim()},${description.trim()}) RETURNING id`;
    skillId = skill.id as string;
  } else {
    const [skill] =
      await tx`SELECT id,plugin_id FROM workflow_skills WHERE id=${skillId} AND archived_at IS NULL FOR UPDATE`;
    if (!skill) return json("not_found", 404);
    if (skill.plugin_id && skill.plugin_id !== packageId)
      return json("package_skill_read_only", 409);
  }
  const [last] =
    await tx`SELECT version,digest FROM workflow_skill_versions WHERE skill_id=${skillId}
     ORDER BY version DESC LIMIT 1`;
  if (last?.digest === digest)
    return json("unchanged", 200, { id: skillId, version: last.version, digest });
  const version = (last?.version ?? 0) + 1;
  if (version > 50) return json("skill_version_limit", 409);
  await tx`INSERT INTO workflow_skill_versions(skill_id,customer_id,workspace_id,version,definition,digest,source_run_id,examples)
    VALUES(${skillId},${who.customer_id},${who.workspace_id},${version},${serialized}::text::jsonb,${digest},${runId},${JSON.stringify(tested)}::text::jsonb)`;
  return json("saved", 201, {
    id: skillId,
    version,
    digest,
    assurance: assurance(definition, tested.length),
  });
}
