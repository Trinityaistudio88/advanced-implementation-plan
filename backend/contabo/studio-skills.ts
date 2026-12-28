import type { SQL } from "bun";
import type { Tier } from "../../src/domain/types";
import { insert } from "../../src/domain/workflow/edit";
import { validate, type Definition } from "../../src/domain/workflow/graph";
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
const route = new RegExp(`^/v1/studio/skills/(${UUID})(?:/(versions|compile|archive))?$`, "i");
const sized = (value: unknown) => JSON.stringify(value ?? null).length <= 16000;

export async function listSkills(tx: SQL) {
  const skills = await tx`SELECT s.id,s.name,s.created_at,
      (SELECT max(v.version) FROM workflow_skill_versions v WHERE v.skill_id=s.id) AS version,
      (SELECT jsonb_agg(v.version ORDER BY v.version DESC) FROM workflow_skill_versions v WHERE v.skill_id=s.id) AS versions
      FROM workflow_skills s WHERE s.archived_at IS NULL ORDER BY s.created_at DESC`;
  return skills.map((s: { versions: unknown }) => ({ ...s, versions: fromJson(s.versions) }));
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
): Promise<Response | null> {
  if (!path.startsWith("/v1/studio/skills")) return null;
  if (path === "/v1/studio/skills" && method === "GET") {
    return json("ok", 200, { skills: await listSkills(tx) });
  }
  const match = route.exec(path);
  const id = match?.[1];
  const verb = match?.[2];
  if (method === "GET" && id && verb === "versions") {
    const [skill] = await tx`SELECT id,name,archived_at FROM workflow_skills WHERE id=${id}`;
    if (!skill) return json("not_found", 404);
    const versions =
      await tx`SELECT version,definition,digest,created_at FROM workflow_skill_versions
      WHERE skill_id=${id} ORDER BY version DESC`;
    return json("ok", 200, {
      skill,
      versions: versions.map((v: { definition: unknown }) => ({
        ...v,
        definition: fromJson(v.definition),
      })),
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
    const block = fromJson<Definition>(row.definition);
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
    return json("compiled", 200, { definition: result, skillId: id, version, digest: row.digest });
  }
  if (!(path === "/v1/studio/skills" || (id && verb === "versions"))) return json("not_found", 404);
  const source = body["definition"];
  const errors = validate(source);
  if (errors.length || !sized(source)) return json("invalid_workflow", 400, { errors });
  // Triggers belong to the host workflow. Reusable content can never carry a webhook or schedule.
  const definition: Definition = { ...(source as Definition), trigger: { type: "manual" } };
  const serialized = JSON.stringify(definition);
  const digest = sha256(serialized);
  let skillId = id;
  if (!skillId) {
    const name = body["name"];
    if (typeof name !== "string" || !name.trim() || name.trim().length > 120)
      return json("invalid_name", 400);
    const [count] =
      await tx`SELECT count(*)::int AS n FROM workflow_skills WHERE archived_at IS NULL`;
    if (count.n >= (tier === "omni" ? 100 : 20)) return json("skill_limit", 409);
    const [duplicate] =
      await tx`SELECT id FROM workflow_skills WHERE lower(name)=lower(${name.trim()})
      AND archived_at IS NULL`;
    if (duplicate) return json("duplicate_skill_name", 409, { id: duplicate.id });
    const [skill] = await tx`INSERT INTO workflow_skills(customer_id,workspace_id,name)
      VALUES(${who.customer_id},${who.workspace_id},${name.trim()}) RETURNING id`;
    skillId = skill.id as string;
  } else {
    const [skill] =
      await tx`SELECT id FROM workflow_skills WHERE id=${skillId} AND archived_at IS NULL FOR UPDATE`;
    if (!skill) return json("not_found", 404);
  }
  const [last] =
    await tx`SELECT version,digest FROM workflow_skill_versions WHERE skill_id=${skillId}
     ORDER BY version DESC LIMIT 1`;
  if (last?.digest === digest)
    return json("unchanged", 200, { id: skillId, version: last.version, digest });
  const version = (last?.version ?? 0) + 1;
  if (version > 50) return json("skill_version_limit", 409);
  await tx`INSERT INTO workflow_skill_versions(skill_id,customer_id,workspace_id,version,definition,digest)
    VALUES(${skillId},${who.customer_id},${who.workspace_id},${version},${serialized}::text::jsonb,${digest})`;
  return json("saved", 201, { id: skillId, version, digest });
}
