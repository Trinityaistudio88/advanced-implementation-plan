import type { SQL } from "bun";
import { progress, type Criterion } from "../../src/domain/objectives";
import { scoped } from "./gateway";
import type { OperationIdentity } from "./operations";
import { lockWorkspace } from "./studio-policy";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

/** One read-only picture of what is running and what needs the owner. */
export async function command(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
): Promise<Response | null> {
  if (path !== "/v1/command") return null;
  if (req.method !== "GET") return json("method_not_allowed", 405);
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w) return json("not_authorized", 403);
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const [runs] = await tx`SELECT
      count(*) FILTER (WHERE status IN ('queued','running'))::int AS running,
      count(*) FILTER (WHERE status='waiting')::int AS waiting,
      count(*) FILTER (WHERE status='failed' AND updated_at>=${since})::int AS failed,
      count(*) FILTER (WHERE status='completed' AND updated_at>=${since})::int AS completed
      FROM workflow_runs`;
    // Each row carries the exact values being approved, so any signed-in device can decide.
    const attention = await tx`
      SELECT CASE WHEN a.kind='ask' THEN 'question' ELSE 'approval' END AS kind,a.run_id AS id,f.name AS title,a.node_id,a.digest,
        a.message AS shown,0 AS risk FROM workflow_approvals a
        JOIN workflow_runs r ON r.id=a.run_id AND r.status='waiting'
        JOIN workflows f ON f.id=r.workflow_id
        WHERE a.status='pending' AND a.expires_at>now()
      UNION ALL SELECT 'action',id,tool,NULL,digest,input::text,risk FROM actions WHERE status='awaiting_approval'
      UNION ALL SELECT 'failed',r.id,f.name,NULL,NULL,NULL,0 FROM workflow_runs r JOIN workflows f ON f.id=r.workflow_id
        WHERE r.status='failed' AND r.updated_at>=${since}
      LIMIT 25`;
    const [counts] = await tx`SELECT
      (SELECT count(*) FROM workflows WHERE enabled AND archived_at IS NULL)::int AS automations,
      (SELECT count(*) FROM action_authorizations WHERE revoked_at IS NULL AND used<max_uses AND expires_at>now())::int AS authorizations`;
    const objectives = await tx`SELECT id,title,criteria FROM objectives WHERE status='active'
      ORDER BY updated_at DESC LIMIT 10`;
    return json("ok", 200, {
      paused: !!w.paused,
      runs,
      attention,
      ...counts,
      objectives: objectives.map((o: { id: string; title: string; criteria: unknown }) => ({
        id: o.id,
        title: o.title,
        progress: progress(
          (typeof o.criteria === "string" ? JSON.parse(o.criteria) : o.criteria) as Criterion[],
        ),
      })),
    });
  });
}
