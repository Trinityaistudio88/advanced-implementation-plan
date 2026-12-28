import type { SQL } from "bun";
import { LIMITS, type Definition } from "../../src/domain/workflow/graph";
import { actions } from "./actions";
import { sha256 } from "./action-engine";
import { scoped } from "./gateway";
import type { OperationIdentity } from "./operations";
import { startRun, suspend } from "./studio-lifecycle";
import { canExecuteStudio, lockWorkspace, overQuota } from "./studio-policy";

/** Watch triggers: run one read-only action on a cadence and start the automation when the
 * result changes. Reading goes through the action engine, so connection permissions, autonomy,
 * limits and evidence apply unchanged. This covers mail, calendars, repositories and pages
 * without a second integration layer. */
const POLL_MS = 10_000;
const FAILURES = 3;
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

interface Watched {
  id: string;
  name: string;
  active_version: number;
  next_at: Date;
  watch_action: string | null;
  watch_digest: string | null;
  definition: unknown;
}

async function ask(db: SQL, who: OperationIdentity, path: string, body?: object) {
  const request = new Request(
    "http://studio.internal" + path,
    body ? { method: "POST", body: JSON.stringify(body) } : {},
  );
  const response = (await actions(db, request, who, path))!;
  return response.json();
}

/** Stable per occurrence, so a restarted worker reuses the read it already asked for. */
const requestId = (w: Watched) => {
  const h = sha256(`${w.id}|${w.active_version}|${new Date(w.next_at).toISOString()}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

export async function pollWatches(db: SQL, who: OperationIdentity, at: Date) {
  const due = await scoped(db, who, async (tx) => {
    if (!canExecuteStudio(await lockWorkspace(tx, who))) return [] as Watched[];
    return tx`SELECT w.id,w.name,w.active_version,w.next_at,w.watch_action,w.watch_digest,v.definition
      FROM workflows w JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.active_version
      WHERE w.enabled AND w.archived_at IS NULL AND w.suspended_at IS NULL
      AND v.definition->'trigger'->>'type'='watch' AND w.next_at<=${at.toISOString()}
      -- A paused watch reads nothing, so a change made meanwhile is noticed when it resumes.
      AND (w.snoozed_until IS NULL OR w.snoozed_until<=now()) LIMIT 5`;
  });
  for (const w of due) await poll(db, who, w as Watched, at);
}

async function poll(db: SQL, who: OperationIdentity, w: Watched, at: Date) {
  const watch = fromJson<Definition>(w.definition).trigger.watch!;
  const later = (ms: number) => new Date(at.getTime() + ms).toISOString();
  const every = Math.max(watch.everyMinutes, LIMITS.watchMinutes.min) * 60_000;
  const fail = (code: string) =>
    scoped(db, who, async (tx) => {
      const [row] = await tx`UPDATE workflows SET watch_action=NULL,next_at=${later(every)},
        watch_failures=watch_failures+1,watch_error=${code} WHERE id=${w.id} RETURNING watch_failures`;
      if (row && row.watch_failures >= FAILURES)
        await suspend(tx, who, w, `watch:${w.id}:${at.getTime()}`);
    });
  if (!w.watch_action) {
    const asked = await ask(db, who, "/v1/actions", {
      requestId: requestId(w),
      tool: watch.tool,
      input: watch.input,
    });
    if (!asked.id) return fail(String(asked.code));
    // Nobody is there to approve a background read, so it must already be allowed to run.
    if (asked.code === "awaiting_approval") {
      await ask(db, who, `/v1/actions/${asked.id}/cancel`, {});
      return fail("watch_needs_automatic_reads");
    }
    await scoped(
      db,
      who,
      (tx) => tx`UPDATE workflows SET watch_action=${asked.id},next_at=${later(POLL_MS)}
        WHERE id=${w.id} AND watch_action IS NULL`,
    );
    return;
  }
  const read = await ask(db, who, `/v1/actions/${w.watch_action}`);
  const status = read.action?.status as string | undefined;
  if (!status || ["failed", "cancelled", "expired", "outcome_uncertain"].includes(status))
    return fail(String(read.action?.code ?? status ?? read.code));
  if (status !== "completed") {
    await scoped(
      db,
      who,
      (tx) => tx`UPDATE workflows SET next_at=${later(POLL_MS)} WHERE id=${w.id}`,
    );
    return;
  }
  const evidence = read.evidence as { kind: string; content?: string }[];
  const content =
    (evidence.find((e) => e.kind === "text") ?? evidence.find((e) => e.kind === "result"))
      ?.content ?? "";
  const digest = sha256(content);
  await scoped(db, who, async (tx) => {
    const locked = await lockWorkspace(tx, who);
    if (!canExecuteStudio(locked)) return;
    const [open] = await tx`SELECT count(*)::int AS n FROM workflow_runs
      WHERE workflow_id=${w.id} AND status IN ('queued','running','waiting','paused')`;
    // A change seen while an earlier run is unfinished keeps the old digest, so it is picked up
    // by a later reading instead of being lost.
    const changed = w.watch_digest !== null && w.watch_digest !== digest;
    const held = changed && (open.n > 0 || (await overQuota(tx, locked!.tier!)));
    // Matching on the action id lets exactly one worker consume this reading.
    const [claimed] = await tx`UPDATE workflows SET watch_action=NULL,
      watch_digest=${held ? w.watch_digest : digest},watch_failures=0,watch_error=NULL,
      next_at=${later(every)}
      WHERE id=${w.id} AND watch_action=${w.watch_action} AND enabled RETURNING id,active_version`;
    if (claimed && changed && !held)
      await startRun(tx, who, claimed as never, "watch:" + w.watch_action, {
        text: content.slice(0, 4000),
      });
  });
}
