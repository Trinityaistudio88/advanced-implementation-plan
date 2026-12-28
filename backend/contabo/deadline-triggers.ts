import type { SQL } from "bun";
import type { OperationIdentity } from "./operations";
import { missingInputs, startRun } from "./studio-lifecycle";

/** Starts an objective's automation a chosen number of days before its deadline. The trigger key
 * carries the deadline, so each one runs once, and moving the deadline arms it again. */
export async function startDeadlineRuns(tx: SQL, who: OperationIdentity, at: Date) {
  const today = at.toISOString().slice(0, 10);
  const due =
    await tx`SELECT o.id AS objective_id,o.title,to_char(o.deadline,'YYYY-MM-DD') AS deadline,
      w.id,w.active_version
    FROM objective_workflows l
    JOIN objectives o ON o.id=l.objective_id AND o.status='active'
    JOIN workflows w ON w.id=l.workflow_id AND w.enabled AND w.archived_at IS NULL
      AND w.suspended_at IS NULL AND w.active_version IS NOT NULL
    WHERE l.days_before IS NOT NULL
      AND o.deadline - l.days_before <= ${today}::date AND o.deadline >= ${today}::date
    LIMIT 25`;
  let started = 0;
  for (const d of due) {
    const input = { objective: d.title, deadline: d.deadline };
    // An automation that needs other values cannot start from a date.
    if ((await missingInputs(tx, d, input)).length) continue;
    if (await startRun(tx, who, d, `deadline:${d.objective_id}:${d.deadline}`, input)) started++;
  }
  return started;
}
