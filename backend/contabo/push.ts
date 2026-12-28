/** Device subscriptions and delivery of inbox notices to them. The inbox stays the record;
 * a push is a best-effort nudge, sent at most once. */
import type { SQL } from "bun";
import { parseSubscription, type PushSubscriptionData } from "../../src/domain/push";
import { seal, unseal } from "./connections";
import { scoped } from "./gateway";
import { heldSince } from "./inbox-preferences";
import type { OperationIdentity } from "./operations";
import type { Send, VapidKeys } from "./web-push";

export const PUSH_LIMITS = { devices: 10, failures: 10, separate: 3, hours: 24 };

const hash = (v: string) => new Bun.CryptoHasher("sha256").update(v).digest("hex");
/** Stored subscriptions are encrypted under a key that lives only with the sender identity.
 * Replacing that identity invalidates browser subscriptions anyway. */
const vaultKey = (vapid: VapidKeys) => hash("trinity-push-subscriptions:" + vapid.privateKey);
const binding = (who: OperationIdentity, id: string) => ({
  ...who,
  provider: "push",
  version: id,
});

/** Call inside the tenant scope. */
export async function pushState(tx: SQL, vapid: VapidKeys | null) {
  const [n] = await tx`SELECT count(*)::int AS n FROM push_subscriptions`;
  return { publicKey: vapid?.publicKey ?? null, devices: n.n as number };
}

export async function subscribe(
  tx: SQL,
  who: OperationIdentity,
  vapid: VapidKeys | null,
  raw: unknown,
) {
  if (!vapid) return { code: "push_not_configured", status: 503 };
  const data = parseSubscription(raw);
  if (!data) return { code: "invalid_subscription", status: 400 };
  const endpoint = hash(data.endpoint);
  const [known] = await tx`SELECT id FROM push_subscriptions WHERE endpoint_hash=${endpoint}`;
  const [count] = await tx`SELECT count(*)::int AS n FROM push_subscriptions`;
  if (!known && count.n >= PUSH_LIMITS.devices) return { code: "device_limit", status: 409 };
  const id: string = known?.id ?? crypto.randomUUID();
  const sealed = await seal(vaultKey(vapid), binding(who, id), JSON.stringify(data));
  await tx`INSERT INTO push_subscriptions(id,customer_id,workspace_id,endpoint_hash,nonce,ciphertext)
    VALUES(${id},${who.customer_id},${who.workspace_id},${endpoint},${sealed.nonce},${sealed.ciphertext})
    ON CONFLICT(workspace_id,endpoint_hash) DO UPDATE
      SET nonce=excluded.nonce,ciphertext=excluded.ciphertext,failures=0`;
  return { code: "subscribed", status: 201 };
}

export async function unsubscribe(tx: SQL, endpoint: unknown) {
  if (typeof endpoint !== "string") return { code: "invalid_subscription", status: 400 };
  await tx`DELETE FROM push_subscriptions WHERE endpoint_hash=${hash(endpoint)}`;
  return { code: "unsubscribed", status: 200 };
}

/** Claims the notices owed a push, then sends outside the transaction. */
export async function pushPending(
  db: SQL,
  who: OperationIdentity,
  vapid: VapidKeys,
  send: Send,
  at = new Date(),
): Promise<number> {
  const job = await scoped(db, who, async (tx) => {
    const [w] = await tx`SELECT tier,paused FROM workspaces
      WHERE id=${who.workspace_id} AND customer_id=${who.customer_id}`;
    if (!w?.tier || w.paused) return null;
    // Quiet hours hold the push exactly as they hold the inbox.
    if (await heldSince(tx, at)) return null;
    const devices =
      await tx`SELECT id,nonce,ciphertext,created_at FROM push_subscriptions FOR UPDATE SKIP LOCKED`;
    if (!devices.length) return null;
    const first = Math.min(...devices.map((d: { created_at: Date }) => +new Date(d.created_at)));
    const since = new Date(Math.max(first, at.getTime() - PUSH_LIMITS.hours * 3_600_000));
    const business = w.tier === "pro" || w.tier === "omni";
    const notices = await tx`UPDATE workspace_notifications SET pushed_at=now()
      WHERE pushed_at IS NULL AND read_at IS NULL AND created_at>=${since.toISOString()}
      AND (scope='personal' OR ${business}) RETURNING title`;
    return notices.length
      ? { devices, titles: notices.map((n: { title: string }) => n.title) }
      : null;
  });
  if (!job) return 0;
  // Only the title travels: it may appear on a locked screen. The text stays in the inbox.
  const messages =
    job.titles.length > PUSH_LIMITS.separate
      ? [{ title: "TRINITY", body: `${job.titles.length} new notifications` }]
      : job.titles.map((title: string) => ({ title }));
  let delivered = 0;
  for (const device of job.devices) {
    let to: PushSubscriptionData | null = null;
    try {
      to = parseSubscription(
        toBrowserShape(
          await unseal(vaultKey(vapid), binding(who, device.id), device.nonce, device.ciphertext),
        ),
      );
    } catch {
      to = null;
    }
    let gone = !to;
    let ok = false;
    for (const message of to ? messages : []) {
      const status = await send(to!, JSON.stringify(message));
      ok = status >= 200 && status < 300;
      gone = status === 404 || status === 410;
      if (!ok) break;
      delivered++;
    }
    await scoped(db, who, async (tx) => {
      if (gone) await tx`DELETE FROM push_subscriptions WHERE id=${device.id}`;
      else if (ok) await tx`UPDATE push_subscriptions SET failures=0 WHERE id=${device.id}`;
      else {
        await tx`UPDATE push_subscriptions SET failures=failures+1 WHERE id=${device.id}`;
        await tx`DELETE FROM push_subscriptions WHERE id=${device.id} AND failures>=${PUSH_LIMITS.failures}`;
      }
    });
  }
  return delivered;
}

function toBrowserShape(stored: string) {
  const { endpoint, p256dh, auth } = JSON.parse(stored) as PushSubscriptionData;
  return { endpoint, keys: { p256dh, auth } };
}
