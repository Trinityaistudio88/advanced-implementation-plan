import type { SQL } from "bun";

/** One run and everything it caused, assembled from the journals that already exist. The root
 * run id is the trace id; nothing is recorded twice. */
export async function trace(tx: SQL, runId: string) {
  const runs = await tx`WITH RECURSIVE up AS (
      SELECT id,parent_run_id FROM workflow_runs WHERE id=${runId}
      UNION ALL SELECT r.id,r.parent_run_id FROM workflow_runs r JOIN up ON r.id=up.parent_run_id),
    tree AS (
      SELECT id FROM up WHERE parent_run_id IS NULL
      UNION ALL SELECT r.id FROM workflow_runs r JOIN tree t ON r.parent_run_id=t.id)
    SELECT r.id,r.parent_run_id,r.workflow_id,r.status,r.trigger_key,r.depth,r.created_at,r.updated_at
    FROM workflow_runs r JOIN tree t ON t.id=r.id ORDER BY r.created_at`;
  if (!runs.length) return null;
  const spans: object[] = [];
  for (const run of runs) {
    const events = await tx`SELECT created_at AS at,'run' AS source,kind,node_id,run_id
      FROM workflow_events WHERE run_id=${run.id} ORDER BY id`;
    const models = await tx`SELECT i.created_at AS at,'model' AS source,i.status AS kind,i.node_id,
      i.run_id,n.model,n.actual,n.cost_micros FROM workflow_invocations i
      JOIN inference_runs n ON n.request_id=i.request_id
      WHERE i.run_id=${run.id} AND i.kind='ai'`;
    const effects = await tx`SELECT e.created_at AS at,'action' AS source,e.kind,i.node_id,i.run_id,
      a.id AS action_id,a.tool FROM workflow_invocations i
      JOIN actions a ON a.request_id=i.request_id JOIN action_events e ON e.action_id=a.id
      WHERE i.run_id=${run.id} AND i.kind='action' ORDER BY e.id`;
    const missions = await tx`SELECT m.created_at AS at,'mission' AS source,m.status AS kind,
      i.node_id,i.run_id,m.id AS mission_id FROM workflow_invocations i
      JOIN missions m ON m.request_id=i.request_id WHERE i.run_id=${run.id} AND i.kind='agent'`;
    spans.push(...events, ...models, ...effects, ...missions);
  }
  const at = (s: object) => new Date((s as { at: Date }).at).getTime();
  return { traceId: runs[0].id as string, runs, spans: spans.sort((a, b) => at(a) - at(b)) };
}
