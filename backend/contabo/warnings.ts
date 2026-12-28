import type { SQL } from "bun";
import { budgetLevels } from "./budget";
import { workerHealth } from "./health";
import type { OperationIdentity } from "./operations";

const SOON_DAYS = 3;
const NEAR_LIMIT = 0.8;
const MIN_RETENTION_DAYS = 30;

/** Things the owner should hear about before they become a problem. Each has a stable key, so
 * it is said once. Call inside the tenant scope. */
export async function raiseWarnings(tx: SQL, who: OperationIdentity, at: Date) {
  const tell = async (key: string, title: string, body: string) => {
    const rows =
      await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body)
      VALUES(${who.customer_id},${who.workspace_id},'personal',${key},${title},${body})
      ON CONFLICT(workspace_id,source_key) DO NOTHING RETURNING id`;
    return rows.length;
  };
  let told = 0;
  const today = at.toISOString().slice(0, 10);
  const soon = new Date(at.getTime() + SOON_DAYS * 86_400_000).toISOString().slice(0, 10);
  const due = await tx`SELECT id,title,to_char(deadline,'YYYY-MM-DD') AS deadline FROM objectives
    WHERE status='active' AND deadline<=${soon}::date LIMIT 25`;
  for (const o of due) {
    const late = o.deadline < today;
    told += await tell(
      `deadline:${o.id}:${o.deadline}:${late ? "late" : "soon"}`,
      o.title,
      late ? "The deadline for this objective has passed." : "This objective is due soon.",
    );
  }
  // Only a service that was running and went quiet: one never deployed is not a fault.
  for (const worker of await workerHealth(tx))
    if (!worker.alive && worker.seenAt)
      told += await tell(
        `service:${today}:${worker.name}`,
        "Background service stopped",
        "Queued work waits until the operator restarts it.",
      );
  for (const level of await budgetLevels(tx))
    if (level.share >= NEAR_LIMIT)
      told += await tell(
        `budget:${level.window === "day" ? today : today.slice(0, 7)}:${level.window}`,
        "AI usage limit",
        level.window === "day"
          ? "Most of today's AI limit has been used."
          : "Most of this month's AI limit has been used.",
      );
  const pending = await tx`SELECT id,tool FROM actions a WHERE status='awaiting_approval'
    AND NOT EXISTS(SELECT 1 FROM workspace_notifications n WHERE n.source_key='action:'||a.id::text)
    LIMIT 25`;
  for (const a of pending)
    told += await tell(
      `action:${a.id}`,
      "Action waiting",
      "An action is waiting for your approval.",
    );
  return told;
}

/** Off unless the operator sets a period. Only notices already read are removed: runs, approvals
 * and evidence are the audit trail and stay. */
export async function applyRetention(tx: SQL, at: Date) {
  const days = Number(Bun.env["TRINITY_RETENTION_DAYS"] ?? 0);
  if (!Number.isInteger(days) || days < MIN_RETENTION_DAYS) return 0;
  const cutoff = new Date(at.getTime() - days * 86_400_000).toISOString();
  const rows = await tx`DELETE FROM workspace_notifications
    WHERE read_at IS NOT NULL AND created_at<${cutoff}
    -- Reminders are deduplicated by their notice, so it stays while the reminder is open.
    AND source_key NOT LIKE 'reminder:%' RETURNING id`;
  return rows.length;
}
