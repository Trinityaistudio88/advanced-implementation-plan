import type { SQL } from "bun";
import {
  DEFAULT_INBOX,
  digestDay,
  quietSince,
  type InboxPreferences,
} from "../../src/domain/quiet-hours";
import type { OperationIdentity } from "./operations";

/** Call inside the tenant scope. */
export async function inboxPreferences(tx: SQL): Promise<InboxPreferences> {
  const [p] =
    await tx`SELECT timezone,quiet_start,quiet_end,digest_at,email_after_hours FROM inbox_preferences`;
  return p
    ? {
        timezone: p.timezone,
        quietStart: p.quiet_start,
        quietEnd: p.quiet_end,
        digestAt: p.digest_at,
        emailAfterHours: p.email_after_hours,
      }
    : DEFAULT_INBOX;
}

export async function saveInboxPreferences(tx: SQL, who: OperationIdentity, p: InboxPreferences) {
  await tx`INSERT INTO inbox_preferences(workspace_id,customer_id,timezone,quiet_start,quiet_end,digest_at,email_after_hours)
    VALUES(${who.workspace_id},${who.customer_id},${p.timezone},${p.quietStart},${p.quietEnd},${p.digestAt},${p.emailAfterHours})
    ON CONFLICT(workspace_id) DO UPDATE SET timezone=excluded.timezone,
      quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end,digest_at=excluded.digest_at,
      email_after_hours=excluded.email_after_hours`;
}

/** Notices that arrived during the current quiet period are held back until it ends. */
export async function heldSince(tx: SQL, at = new Date()) {
  return quietSince(await inboxPreferences(tx), at);
}

/** One summary a day, built from stored state without any model call. */
export async function sendDigest(tx: SQL, who: OperationIdentity, at: Date) {
  const day = digestDay(await inboxPreferences(tx), at);
  if (!day) return 0;
  const since = new Date(at.getTime() - 86_400_000).toISOString();
  const [n] = await tx`SELECT
    (SELECT count(*) FROM workflow_runs WHERE status='completed' AND updated_at>=${since})::int AS done,
    (SELECT count(*) FROM workflow_runs WHERE status='failed' AND updated_at>=${since})::int AS failed,
    (SELECT count(*) FROM workflow_runs WHERE status='waiting')::int AS waiting,
    (SELECT count(*) FROM workspace_notifications WHERE read_at IS NULL)::int AS unread`;
  const body = `Completed: ${n.done}\nFailed: ${n.failed}\nWaiting: ${n.waiting}\nUnread: ${n.unread}`;
  const [row] =
    await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body)
    VALUES(${who.customer_id},${who.workspace_id},'personal',${"digest:" + day},'Daily digest',${body})
    ON CONFLICT(workspace_id,source_key) DO NOTHING RETURNING id`;
  return row ? 1 : 0;
}
