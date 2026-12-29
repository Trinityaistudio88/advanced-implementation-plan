/** Requests that needed something not yet connected. Kept so the owner is told, once, when it can
 * be built. Nothing is drafted or run from here: drafting spends model money and is theirs to ask. */
import type { SQL } from "bun";
import { analyzeGap, type Need } from "../../src/domain/capabilities/registry";
import { registry } from "./capabilities";
import type { OperationIdentity } from "./operations";

/** Bounds both storage and the work done on each automation cycle. */
export const GAP_LIMIT = 10;

const covered = (needs: Pick<Need, "status">[]) => needs.every((n) => n.status === "covered");

/** Call inside the tenant scope. Keeps an uncovered request and drops one that is now covered. */
export async function trackGap(tx: SQL, who: OperationIdentity, objective: string, needs: Need[]) {
  if (covered(needs)) {
    await tx`DELETE FROM workflow_gaps WHERE objective=${objective}`;
    return;
  }
  await tx`INSERT INTO workflow_gaps(customer_id,workspace_id,objective)
    VALUES(${who.customer_id},${who.workspace_id},${objective})
    ON CONFLICT(workspace_id,md5(objective)) DO NOTHING`;
  await tx`DELETE FROM workflow_gaps WHERE id NOT IN
    (SELECT id FROM workflow_gaps ORDER BY created_at DESC,id LIMIT ${GAP_LIMIT})`;
}

export const listGaps = (tx: SQL) =>
  tx`SELECT id,objective,ready_at IS NOT NULL AS ready FROM workflow_gaps
    ORDER BY created_at DESC,id LIMIT ${GAP_LIMIT}`;

export async function forgetGap(tx: SQL, id: string) {
  const rows = await tx`DELETE FROM workflow_gaps WHERE id=${id} RETURNING id`;
  return rows.length > 0;
}

/** Marks and returns the waiting requests whose needs are all met now. */
export async function readyGaps(tx: SQL, who: OperationIdentity) {
  const waiting = await tx`SELECT id,objective FROM workflow_gaps WHERE ready_at IS NULL`;
  if (!waiting.length) return [];
  const all = await registry(tx, who.workspace_id);
  const ready = waiting.filter((g: { objective: string }) =>
    covered(analyzeGap(g.objective, all)),
  ) as { id: string; objective: string }[];
  for (const g of ready) await tx`UPDATE workflow_gaps SET ready_at=now() WHERE id=${g.id}`;
  return ready;
}
