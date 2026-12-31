import type { SQL } from "bun";
import { hasFeature } from "../../src/domain/entitlements";
import { conceptSearch } from "../../src/domain/knowledge-search";
import { PASSAGE_SIZE, PASSAGE_STRIDE, validPassageRef } from "../../src/domain/document-passage";
import { validDocumentContext } from "../../src/domain/document-context";
import { scoped } from "./gateway";
import { lockWorkspace } from "./studio-policy";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
/** Shared workspace library only. No joins to personal memories, business chats, or credentials.
 * The current artifact version is authoritative; the result points to exact character offsets. */
export async function documentKnowledge(db: SQL, req: Request, who: OperationIdentity) {
  if (req.method !== "POST") return json("method_not_allowed", 405);
  const body = await req.json().catch(() => null),
    q = typeof body?.q === "string" ? body.q.trim().toLowerCase() : "";
  if (q.length < 2 || q.length > 100) return json("invalid_search", 400);
  const { direct, expanded } = conceptSearch(q),
    any = expanded.replaceAll(" & ", " | ");
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w?.tier || w.paused || !hasFeature(w.tier, "memory.advanced"))
      return json("not_authorized", 403);
    await tx`SET LOCAL statement_timeout='4s'`;
    const results = await tx`WITH query AS (
    SELECT to_tsquery('english',${direct}) || to_tsquery('spanish',${direct}) AS dq,
      to_tsquery('english',${expanded}) || to_tsquery('spanish',${expanded}) AS eq,
      to_tsquery('english',${any}) || to_tsquery('spanish',${any}) AS aq
  ), docs AS (
    SELECT a.id,a.name,a.project,v.version,v.content,
      to_tsvector('english',translate(lower(v.content),'áéíóúüñ','aeiouun')) ||
      to_tsvector('spanish',translate(lower(v.content),'áéíóúüñ','aeiouun')) AS vec
    FROM artifacts a JOIN LATERAL (SELECT version,content FROM artifact_versions WHERE artifact_id=a.id ORDER BY version DESC LIMIT 1) v ON true
    WHERE a.archived_at IS NULL AND a.mime IN ('text/plain','text/markdown','text/csv')
  ), shortlisted AS (
    SELECT d.* FROM docs d CROSS JOIN query q
    WHERE strpos(lower(d.content),${q})>0 OR d.vec @@ q.aq
    ORDER BY (strpos(lower(d.content),${q})>0) DESC,(d.vec @@ q.eq) DESC,ts_rank(d.vec,q.aq) DESC,d.id LIMIT 25
  ), passages AS (
    SELECT d.id,d.name,d.project,d.version,g.start,substring(d.content FROM g.start FOR ${PASSAGE_SIZE}) AS excerpt
    FROM shortlisted d CROSS JOIN LATERAL generate_series(1,char_length(d.content),${PASSAGE_STRIDE}) AS g(start)
  ), vectors AS (
    SELECT p.*,to_tsvector('english',translate(lower(p.excerpt),'áéíóúüñ','aeiouun')) ||
      to_tsvector('spanish',translate(lower(p.excerpt),'áéíóúüñ','aeiouun')) AS vec FROM passages p
  ), ranked AS (
    SELECT v.*, CASE WHEN strpos(lower(v.excerpt),${q})>0 THEN 4 WHEN v.vec @@ q.dq THEN 3
       WHEN v.vec @@ q.eq THEN 2 WHEN v.vec @@ q.aq THEN 1 ELSE 0 END AS score,ts_rank(v.vec,q.aq) AS rank
    FROM vectors v CROSS JOIN query q
  ), limited AS (
    SELECT *,row_number() OVER(PARTITION BY id ORDER BY score DESC,rank DESC,start) AS per_doc FROM ranked WHERE score>0
  ) SELECT id,name,project,version,start,excerpt,CASE score WHEN 4 THEN 'literal' WHEN 3 THEN 'keyword' WHEN 2 THEN 'concept' ELSE 'partial' END AS match
    FROM limited WHERE per_doc<=3 ORDER BY score DESC,rank DESC,id,start LIMIT 15`;
    return json("ok", 200, { results });
  });
}
/** Revalidate access, current version, and exact excerpt on submission; a client cannot supply a
 * fabricated document body in lieu of the selected source. Return null on stale or foreign IDs. */
export async function selectedDocumentPassage(db: SQL, who: OperationIdentity, ref: unknown) {
  if (!validPassageRef(ref)) return null;
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w?.tier || w.paused || !hasFeature(w.tier, "memory.advanced")) return null;
    const [r] =
      await tx`SELECT a.id,a.name,a.project,v.version,substring(v.content FROM ${ref.start} FOR ${PASSAGE_SIZE}) AS excerpt
    FROM artifacts a JOIN LATERAL (SELECT version,content FROM artifact_versions WHERE artifact_id=a.id ORDER BY version DESC LIMIT 1) v ON true
    WHERE a.id=${ref.artifactId} AND a.archived_at IS NULL AND a.mime IN ('text/plain','text/markdown','text/csv')
    AND v.version=${ref.version} AND char_length(v.content)>=${ref.start}`;
    if (!r || !r.excerpt || !validDocumentContext(r.excerpt)) return null;
    return {
      id: r.id,
      name: r.name,
      project: r.project,
      version: r.version,
      start: ref.start,
      excerpt: r.excerpt,
    };
  });
}
