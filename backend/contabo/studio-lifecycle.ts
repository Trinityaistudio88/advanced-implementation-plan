import type { Definition } from "../../src/domain/workflow/graph";
import { inputProblems } from "../../src/domain/workflow/inputs";
import type { SQL } from "bun";
import type { States } from "../../src/domain/workflow/graph";
import { move, note } from "./action-engine";
import { transition } from "./mission-engine";
import type { OperationIdentity } from "./operations";
import { pluginSkillRevoked } from "./studio-policy";

/** What happens to a run's history and to the work it started. Shared by the API and the worker,
 * so pausing or cancelling means the same thing wherever it comes from. */
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function event(
  tx: SQL,
  who: OperationIdentity,
  runId: string,
  kind: string,
  nodeId: string | null = null,
  detail: object = {},
) {
  await tx`INSERT INTO workflow_events(run_id,customer_id,workspace_id,node_id,kind,detail)
    VALUES(${runId},${who.customer_id},${who.workspace_id},${nodeId},${kind},${JSON.stringify(detail)}::text::jsonb)`;
}

/** Trigger keys of runs nobody asked for just now. */
export const AUTOMATIC = /^(schedule|hook|watch|after|mission|deadline):/;

/** `parent` links nested runs for pause and cancel; `depth` also counts follow-up runs, which
 * are not children, so no chain of automations can grow without bound. */
export async function missingInputs(
  tx: SQL,
  w: { id: string; active_version: number },
  input: unknown,
): Promise<string[]> {
  const [v] = await tx`SELECT definition FROM workflow_versions
    WHERE workflow_id=${w.id} AND version=${w.active_version}`;
  const definition = typeof v.definition === "string" ? JSON.parse(v.definition) : v.definition;
  return inputProblems((definition as Definition).inputs, input);
}

export async function startRun(
  tx: SQL,
  who: OperationIdentity,
  workflow: { id: string; active_version: number },
  triggerKey: string,
  input: unknown,
  lineage: { parent: string | null; depth: number } = { parent: null, depth: 0 },
) {
  const [version] = await tx`SELECT definition FROM workflow_versions
    WHERE workflow_id=${workflow.id} AND version=${workflow.active_version}`;
  if (!version || (await pluginSkillRevoked(tx, version.definition))) return null;
  // While an automation is paused by date, only the owner or a parent run can start it.
  const [row] =
    await tx`INSERT INTO workflow_runs(customer_id,workspace_id,workflow_id,version,trigger_key,input,wake_at,parent_run_id,depth)
    SELECT ${who.customer_id},${who.workspace_id},${workflow.id},${workflow.active_version},${triggerKey},${JSON.stringify(input ?? {})}::text::jsonb,date_trunc('milliseconds',clock_timestamp()),${lineage.parent},${lineage.depth}
    WHERE NOT (${AUTOMATIC.test(triggerKey)} AND EXISTS(SELECT 1 FROM workflows
      WHERE id=${workflow.id} AND snoozed_until>clock_timestamp()))
    ON CONFLICT(workflow_id,trigger_key) DO NOTHING RETURNING id`;
  if (row) await event(tx, who, row.id, "queued");
  return (row?.id as string | undefined) ?? null;
}

/** Stops automatic triggers once; the owner is told why and resumes them deliberately. */
export async function suspend(
  tx: SQL,
  who: OperationIdentity,
  workflow: { id: string; name: string },
  key: string,
) {
  const [w] = await tx`UPDATE workflows SET suspended_at=now()
    WHERE id=${workflow.id} AND suspended_at IS NULL RETURNING id`;
  if (!w) return false;
  await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body)
    VALUES(${who.customer_id},${who.workspace_id},'personal',${"workflow-suspended:" + key},${workflow.name},
      'Automatic triggers were paused after repeated failures. Open Automation Studio to fix and resume.')
    ON CONFLICT(workspace_id,source_key) DO NOTHING`;
  return true;
}

/** Cancel children in the SAME workspace-locked transaction as the parent transition.
 * The invocation is persisted before delegation, so even a child whose result was never
 * checkpointed can be found. Legacy refs are included for safe upgrades. */
export async function withdraw(tx: SQL, who: OperationIdentity, runId: string) {
  const [run] = await tx`SELECT state FROM workflow_runs WHERE id=${runId}`;
  const legacy = Object.values(fromJson<States>(run?.state ?? {}))
    .filter((s) => s.status !== "completed" && s.ref && UUID.test(s.ref))
    .map((s) => s.ref!);
  const actionRows = await tx`SELECT a.id,a.status FROM actions a
    WHERE (a.id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(legacy)}::text::jsonb)) OR EXISTS(SELECT 1 FROM workflow_invocations i
      WHERE i.run_id=${runId} AND i.kind='action' AND i.request_id=a.request_id))
    AND a.status IN ('queued','awaiting_approval','executing') FOR UPDATE`;
  for (const a of actionRows) {
    if (a.status === "executing") await note(tx, who, a.id, "cancel_requested", { runId });
    else await move(tx, who, a.id, "cancelled", "workflow_cancelled");
  }
  const missions = await tx`SELECT m.id FROM missions m
    WHERE (m.id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(legacy)}::text::jsonb)) OR EXISTS(SELECT 1 FROM workflow_invocations i
      WHERE i.run_id=${runId} AND i.kind='agent' AND i.request_id=m.request_id))
    AND m.status NOT IN ('completed','partially_completed','failed','cancelled','expired') FOR UPDATE`;
  for (const m of missions)
    if (await transition(tx, who, m.id, "cancelled", "workflow_cancelled"))
      await tx`UPDATE mission_tasks SET status='cancelled' WHERE mission_id=${m.id}
        AND status IN ('queued','running','needs_review')`;
  await tx`UPDATE workflow_approvals SET status='cancelled',decided_at=now()
    WHERE run_id=${runId} AND status='pending'`;
}

/** Applies a parent's pause, resume or cancel to every nested run. Changing their status keeps
 * every existing admission check (actions, specialists, models) working without new rules. */
export async function cascade(
  tx: SQL,
  who: OperationIdentity,
  runId: string,
  verb: "pause" | "resume" | "cancel",
) {
  const nested = await tx`WITH RECURSIVE tree AS (
      SELECT id FROM workflow_runs WHERE parent_run_id=${runId}
      UNION ALL SELECT r.id FROM workflow_runs r JOIN tree t ON r.parent_run_id=t.id)
    SELECT r.id,r.status,r.paused_by_parent FROM workflow_runs r JOIN tree t ON t.id=r.id
    FOR UPDATE OF r`;
  for (const child of nested) {
    const open = ["queued", "running", "waiting"].includes(child.status);
    let status: string;
    if (verb === "pause" && open) status = "paused";
    else if (verb === "resume" && child.status === "paused" && child.paused_by_parent)
      status = "queued";
    else if (verb === "cancel" && (open || child.status === "paused")) status = "cancelled";
    else continue;
    await tx`UPDATE workflow_runs SET status=${status},paused_by_parent=${verb === "pause"},
      wake_at=date_trunc('milliseconds',clock_timestamp()),lease_owner=NULL,lease_expires_at=NULL,
      updated_at=now() WHERE id=${child.id}`;
    await event(tx, who, child.id, "parent_" + verb);
    if (verb === "cancel") await withdraw(tx, who, child.id);
  }
}
