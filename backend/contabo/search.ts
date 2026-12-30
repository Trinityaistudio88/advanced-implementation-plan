import type { SQL } from "bun";
import { scoped } from "./gateway";
import { lockWorkspace } from "./studio-policy";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

/** Literal, read-only search. Shared workspace objects require their own explicit scope. */
export async function search(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
): Promise<Response | null> {
  if (path !== "/v1/search") return null;
  if (req.method !== "GET") return json("method_not_allowed", 405);
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const scope = url.searchParams.get("scope") ?? "";
  if (q.length < 2 || q.length > 100 || !["personal", "business", "workspace"].includes(scope))
    return json("invalid_search", 400);
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w?.tier || (scope === "business" && w.tier === "essential"))
      return json("not_authorized", 403);
    const results =
      scope === "workspace"
        ? await tx`
      SELECT kind,id,title FROM (
        SELECT 'artifact' AS kind,id,name AS title FROM artifacts WHERE archived_at IS NULL AND strpos(lower(name),${q})>0
        UNION ALL SELECT 'skill',id,name FROM workflow_skills WHERE archived_at IS NULL AND strpos(lower(name),${q})>0
        UNION ALL SELECT 'workflow',id,name FROM workflows WHERE archived_at IS NULL AND strpos(lower(name),${q})>0
        UNION ALL SELECT 'plugin',id,name FROM plugins WHERE strpos(lower(name),${q})>0
        UNION ALL SELECT 'objective',id,title FROM objectives WHERE status='active' AND strpos(lower(title),${q})>0
      ) AS matches ORDER BY CASE WHEN lower(title)=${q} THEN 0 WHEN strpos(lower(title),${q})=1 THEN 1 ELSE 2 END,title,id LIMIT 50`
        : await tx`SELECT kind,id,title FROM (
        SELECT 'conversation' AS kind,c.id,c.title FROM chat_conversations c WHERE c.scope=${scope}
          AND (strpos(lower(c.title),${q})>0 OR EXISTS(SELECT 1 FROM chat_turns t WHERE t.conversation_id=c.id AND (strpos(lower(t.question),${q})>0 OR strpos(lower(t.answer),${q})>0)))
        UNION ALL SELECT 'task',id,title FROM operation_items WHERE scope=${scope} AND strpos(lower(title),${q})>0
        UNION ALL SELECT 'notification',id,title FROM workspace_notifications WHERE scope=${scope} AND strpos(lower(title),${q})>0
        UNION ALL SELECT 'memory',id,left(content,120) FROM memory_records WHERE ${scope}='personal' AND NOT sensitive AND workflow_id IS NULL AND strpos(lower(content),${q})>0
      ) AS matches ORDER BY CASE WHEN lower(title)=${q} THEN 0 WHEN strpos(lower(title),${q})=1 THEN 1 ELSE 2 END,title,id LIMIT 50`;
    return json("ok", 200, { results });
  });
}
