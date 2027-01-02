/** A notice left unread long enough is also sent by email. The inbox stays the record. */
import type { SQL } from "bun";
import { scoped } from "./gateway";
import { heldSince, inboxPreferences } from "./inbox-preferences";
import type { OperationIdentity } from "./operations";

export type Mail = (email: string, titles: string[]) => Promise<boolean>;

/** Null when the operator has not configured a delivery service. */
export function mailer(): Mail | null {
  const url = Bun.env["NOTIFY_DELIVERY_URL"];
  const token = Bun.env["NOTIFY_DELIVERY_TOKEN"];
  if (!url?.startsWith("https://") || !token) return null;
  return async (email, titles) => {
    const r = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({ email, titles, product: "TRINITY-ONE" }),
      signal: AbortSignal.timeout(15000),
    });
    return r.ok;
  };
}

export async function emailUnread(db: SQL, who: OperationIdentity, send: Mail, at = new Date()) {
  const job = await scoped(db, who, async (tx) => {
    const [w] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces
      WHERE id=${who.workspace_id} AND customer_id=${who.customer_id}`;
    if (!w?.tier || w.paused) return null;
    const { emailAfterHours } = await inboxPreferences(tx);
    if (!emailAfterHours || (await heldSince(tx, at))) return null;
    const before = new Date(at.getTime() - emailAfterHours * 3_600_000).toISOString();
    // Old backlog is not mailed when someone first turns this on.
    const after = new Date(at.getTime() - 72 * 3_600_000).toISOString();
    const business = w.tier === "pro" || w.tier === "omni";
    const notices = await tx`UPDATE workspace_notifications SET emailed_at=${at.toISOString()}
      WHERE emailed_at IS NULL AND read_at IS NULL AND created_at<=${before} AND created_at>=${after}
      AND (scope='personal' OR ${business}) RETURNING id,title`;
    if (!notices.length) return null;
    const [c] = await tx`SELECT email FROM customers WHERE id=${who.customer_id}`;
    return { email: c.email as string, notices: [...notices] as { id: string; title: string }[] };
  });
  if (!job) return 0;
  // Only titles leave the server. A network error leaves the notice claimed: whether it was
  // delivered is unknown, and a repeat is worse than a miss because the inbox still has it.
  const sent = await send(
    job.email,
    job.notices.slice(0, 20).map((n) => n.title),
  );
  if (!sent)
    await scoped(db, who, async (tx) => {
      for (const n of job.notices)
        await tx`UPDATE workspace_notifications SET emailed_at=NULL WHERE id=${n.id}`;
    });
  return sent ? job.notices.length : 0;
}
