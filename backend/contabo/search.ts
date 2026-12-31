import type { SQL } from "bun";
import { conceptSearch } from "../../src/domain/knowledge-search";
import { scoped } from "./gateway";
import { lockWorkspace } from "./studio-policy";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

/** Authenticated read-only retrieval. The UI sends POST so private search terms stay out of URLs.
 * Legacy GET remains supported; neither method writes a record or calls a model.
 */
export async function search(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
): Promise<Response | null> {
  if (path !== "/v1/search") return null;
  if (!["GET", "POST"].includes(req.method)) return json("method_not_allowed", 405);
  const url = new URL(req.url);
  const body =
    req.method === "POST"
      ? await req.json().catch(() => null)
      : { q: url.searchParams.get("q"), scope: url.searchParams.get("scope") };
  const q = typeof body?.q === "string" ? body.q.trim().toLowerCase() : "";
  const scope = body?.scope;
  if (q.length < 2 || q.length > 100 || !["personal", "business", "workspace"].includes(scope))
    return json("invalid_search", 400);
  const { direct, expanded } = conceptSearch(q);
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w?.tier || (scope === "business" && w.tier === "essential"))
      return json("not_authorized", 403);
    await tx`SET LOCAL statement_timeout = '4s'`;
    // Each document is owned by the RLS identity. Do not join private memory to shared tools,
    // search archived records, or return hidden skill memory, credentials or artifact content.
    const results = await tx`WITH docs AS (
      SELECT 'artifact' AS kind,a.id,a.name AS title,concat(a.project,' ',left(v.content,32000)) AS body
        FROM artifacts a LEFT JOIN LATERAL (SELECT content FROM artifact_versions WHERE artifact_id=a.id ORDER BY version DESC LIMIT 1) v ON true
        WHERE ${scope}='workspace' AND a.archived_at IS NULL
        UNION ALL SELECT 'skill',id,name,'' FROM workflow_skills WHERE ${scope}='workspace' AND archived_at IS NULL
        UNION ALL SELECT 'workflow',id,name,'' FROM workflows WHERE ${scope}='workspace' AND archived_at IS NULL
        UNION ALL SELECT 'plugin',id,name,'' FROM plugins WHERE ${scope}='workspace'
        UNION ALL SELECT 'objective',id,title,'' FROM objectives WHERE ${scope}='workspace' AND status='active'
        UNION ALL SELECT 'conversation' AS kind,c.id,c.title,concat(t.question,' ',t.answer) AS body
        FROM chat_conversations c LEFT JOIN chat_turns t ON t.conversation_id=c.id WHERE c.scope=${scope}
        UNION ALL SELECT 'task',id,title,'' FROM operation_items WHERE scope=${scope}
        UNION ALL SELECT 'notification',id,title,'' FROM workspace_notifications WHERE scope=${scope}
        UNION ALL SELECT 'memory',id,left(content,120),content FROM memory_records WHERE ${scope}='personal' AND consent AND scope='personal' AND NOT sensitive AND workflow_id IS NULL
    ), normalized AS (
      SELECT kind,id,title,body,
        translate(lower(title),'áéíóúüñ','aeiouun') AS nt,
        translate(lower(body),'áéíóúüñ','aeiouun') AS nb
      FROM docs
    ), vectors AS (
      SELECT *,
        to_tsvector('english',nt) || to_tsvector('spanish',nt) AS tv,
        to_tsvector('english',nb) || to_tsvector('spanish',nb) AS bv,
        to_tsquery('english',${direct}) || to_tsquery('spanish',${direct}) AS dq,
        to_tsquery('english',${expanded}) || to_tsquery('spanish',${expanded}) AS eq
      FROM normalized
    ), ranked AS (
      SELECT kind,id,title,CASE
        WHEN lower(title)=${q} THEN 6
        WHEN strpos(lower(title),${q})=1 THEN 5
        WHEN strpos(lower(title),${q})>0 OR tv @@ dq THEN 4
        WHEN strpos(lower(body),${q})>0 OR bv @@ dq THEN 3
        WHEN (tv || bv) @@ dq THEN 2
        WHEN (tv || bv) @@ eq THEN 1
        ELSE 0 END AS score
      FROM vectors
    ), best AS (SELECT DISTINCT ON(kind,id) kind,id,title,score FROM ranked WHERE score>0 ORDER BY kind,id,score DESC)
    SELECT kind,id,title,CASE WHEN score>=5 THEN 'exact' WHEN score=4 THEN 'title' WHEN score>=2 THEN 'content' ELSE 'related' END AS match
    FROM best ORDER BY score DESC,title,id LIMIT 50`;
    return json("ok", 200, { results });
  });
}
