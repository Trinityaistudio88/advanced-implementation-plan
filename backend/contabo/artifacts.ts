/** The one place documents are written: the API and the automation engine both use it. */
import type { SQL } from "bun";
import {
  ARTIFACT_LIMITS,
  isArtifactType,
  parseArtifactExpectation,
} from "../../src/domain/artifacts";
import { inspectInteractiveArtifact } from "../../src/domain/interactive-artifact";
import { sha256 } from "./action-engine";
import { scoped } from "./gateway";
import { lockWorkspace } from "./studio-policy";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const route = new RegExp(`^/v1/artifacts/(${UUID})(?:/(archive))?$`, "i");

/** Writing the same name again adds a version; identical content adds nothing, so a retried
 * step cannot duplicate. Returns an error code on refusal. The caller holds the workspace lock. */
export async function saveArtifact(
  tx: SQL,
  who: OperationIdentity,
  input: {
    name: unknown;
    content: unknown;
    mime?: unknown;
    project?: unknown;
    source: string;
    expected?: unknown;
  },
) {
  const { content, mime, project } = input;
  const expected =
    input.expected === undefined ? undefined : parseArtifactExpectation(input.expected);
  if (expected === null) return "invalid_artifact_expectation";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > ARTIFACT_LIMITS.name) return "invalid_name";
  if (typeof content !== "string" || !content || content.length > ARTIFACT_LIMITS.content)
    return "invalid_content";
  if (mime !== undefined && !isArtifactType(mime)) return "invalid_type";
  if (
    project !== undefined &&
    (typeof project !== "string" || project.length > ARTIFACT_LIMITS.project)
  )
    return "invalid_project";
  let [found] = await tx`SELECT id,mime,project FROM artifacts WHERE lower(name)=lower(${name})
    AND archived_at IS NULL`;
  if (expected && expected.id !== (found?.id ?? null)) return "artifact_version_conflict";
  const [current] = found
    ? await tx`SELECT version,sha256 FROM artifact_versions WHERE artifact_id=${found.id} ORDER BY version DESC LIMIT 1`
    : [];
  if (expected && expected.version !== (current?.version ?? 0)) return "artifact_version_conflict";
  const projectChanged = found && project !== undefined && project !== found.project;
  const effectiveMime = mime ?? found?.mime ?? "text/markdown";
  if (
    effectiveMime === "application/json" &&
    inspectInteractiveArtifact(content).status === "invalid"
  )
    return "invalid_interactive_artifact";
  // A document keeps its format across versions; earlier versions share its MIME metadata.
  if (found && mime !== undefined && mime !== found.mime) return "artifact_type_changed";
  if (!found) {
    const [count] = await tx`SELECT count(*)::int AS n FROM artifacts WHERE archived_at IS NULL`;
    if (count.n >= ARTIFACT_LIMITS.count) return "artifact_limit";
    [found] = await tx`INSERT INTO artifacts(customer_id,workspace_id,name,project,mime)
      VALUES(${who.customer_id},${who.workspace_id},${name},${project ?? ""},${mime ?? "text/markdown"})
      RETURNING id`;
  }
  const last = current;
  const digest = sha256(content);
  if (last?.sha256 === digest && !projectChanged)
    return { id: found.id as string, version: last.version as number };
  const version = (last?.version ?? 0) + 1;
  if (version > ARTIFACT_LIMITS.versions) return "artifact_version_limit";
  await tx`INSERT INTO artifact_versions(artifact_id,customer_id,workspace_id,version,content,sha256,source)
    VALUES(${found.id},${who.customer_id},${who.workspace_id},${version},${content},${digest},${input.source})`;
  await tx`UPDATE artifacts SET updated_at=now(),
    project=COALESCE(${project ?? null},project),mime=COALESCE(${mime ?? null},mime)
    WHERE id=${found.id}`;
  return { id: found.id as string, version };
}

export async function artifacts(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
): Promise<Response | null> {
  if (path !== "/v1/artifacts" && !path.startsWith("/v1/artifacts/")) return null;
  const match = route.exec(path);
  if (req.method === "GET") {
    const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 100).toLowerCase();
    return scoped(db, who, async (tx) => {
      if (match && !match[2]) {
        const [artifact] =
          await tx`SELECT id,name,project,mime,archived_at IS NOT NULL AS archived FROM artifacts WHERE id=${match[1]!}`;
        if (artifact) {
          const versions = await tx`SELECT version,content,sha256,source,created_at
            FROM artifact_versions WHERE artifact_id=${artifact.id} ORDER BY version DESC LIMIT 20`;
          return json("ok", 200, { artifact, versions });
        }
        // Results of specialist missions stay where the mission wrote them; they are read here.
        const [made] = await tx`SELECT id,name,mime,version,content,sha256,created_at
          FROM mission_artifacts WHERE id=${match[1]!}`;
        return made
          ? json("ok", 200, {
              artifact: {
                id: made.id,
                name: made.name,
                project: "",
                mime: made.mime,
                readOnly: true,
              },
              versions: [{ ...made, source: "mission" }],
            })
          : json("not_found", 404);
      }
      const rows = await tx`SELECT * FROM (
          SELECT a.id,a.name,a.project,a.mime,a.updated_at,FALSE AS read_only,
            (SELECT max(version) FROM artifact_versions v WHERE v.artifact_id=a.id) AS version,
            (SELECT content FROM artifact_versions v WHERE v.artifact_id=a.id ORDER BY version DESC LIMIT 1) AS content
          FROM artifacts a WHERE a.archived_at IS NULL
          UNION ALL
          SELECT id,name,'',mime,created_at,TRUE,version,content FROM mission_artifacts
        ) x WHERE ${q}='' OR position(${q} in lower(name||' '||project||' '||content))>0
        ORDER BY updated_at DESC LIMIT 50`;
      return json("ok", 200, {
        artifacts: rows.map(({ content: _content, ...row }: { content: string }) => row),
      });
    });
  }
  if (req.method !== "POST") return json("method_not_allowed", 405);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w) return json("not_authorized", 403);
    if (match?.[2] === "archive") {
      if (body && Object.hasOwn(body, "expected")) {
        const expected = parseArtifactExpectation(body["expected"]);
        if (!expected || expected.id !== match[1]) return json("invalid_artifact_expectation", 400);
        const [latest] =
          await tx`SELECT max(v.version)::int AS version FROM artifact_versions v JOIN artifacts a ON a.id=v.artifact_id WHERE a.id=${match[1]!} AND a.archived_at IS NULL`;
        if (latest?.version !== expected.version) return json("artifact_version_conflict", 409);
      }
      const [row] = await tx`UPDATE artifacts SET archived_at=now() WHERE id=${match[1]!}
        AND archived_at IS NULL RETURNING id`;
      return row ? json("archived") : json("not_found", 404);
    }
    if (path !== "/v1/artifacts" || !body) return json("invalid_request", 400);
    const saved = await saveArtifact(tx, who, {
      name: body["name"],
      content: body["content"],
      mime: body["mime"],
      project: body["project"],
      source: "owner",
      expected: body["expected"],
    });
    return typeof saved === "string"
      ? json(saved, saved === "artifact_version_conflict" ? 409 : 400)
      : json("saved", 201, saved);
  });
}
