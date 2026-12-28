import type { SQL } from "bun";
import type { Criterion } from "../../src/domain/objectives";
import type { Tier } from "../../src/domain/types";
import type { OperationIdentity } from "./operations";
import { startRun } from "./studio-lifecycle";
import { overQuota } from "./studio-policy";

export const AUTOPILOT_LIMITS = { perDay: 24, days: 30 };
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

/** Keeps an objective moving inside the boundary the owner set: its linked automations take
 * turns, one at a time, until every criterion has evidence or the permission ends. Attaching
 * evidence and completing remain the owner's decisions. */
export async function pollMissions(tx: SQL, who: OperationIdentity, tier: Tier, at: Date) {
  const active = await tx`SELECT id,criteria,autopilot_per_day FROM objectives
    WHERE status='active' AND autopilot_until>${at.toISOString()}
    AND (deadline IS NULL OR deadline>=${at.toISOString().slice(0, 10)}::date)
    ORDER BY priority`;
  for (const o of active) {
    if (fromJson<Criterion[]>(o.criteria).every((c) => c.runId)) continue;
    const [busy] = await tx`SELECT 1 FROM workflow_runs r JOIN objective_workflows l
      ON l.workflow_id=r.workflow_id AND l.objective_id=${o.id}
      WHERE r.status IN ('queued','running','waiting','paused') LIMIT 1`;
    if (busy || (await overQuota(tx, tier))) continue;
    // The day is cut into equal slots, so the daily limit holds without a counter.
    const slot = Math.floor(at.getTime() / (86_400_000 / o.autopilot_per_day));
    const key = `mission:${o.id}:${o.autopilot_per_day}:${slot}`;
    const [used] = await tx`SELECT 1 FROM workflow_runs WHERE trigger_key=${key}`;
    if (used) continue;
    const [next] = await tx`SELECT w.id,w.active_version FROM workflows w
      JOIN objective_workflows l ON l.workflow_id=w.id AND l.objective_id=${o.id}
      WHERE w.enabled AND w.archived_at IS NULL AND w.suspended_at IS NULL
      AND w.active_version IS NOT NULL
      ORDER BY (SELECT max(created_at) FROM workflow_runs r WHERE r.workflow_id=w.id) NULLS FIRST
      LIMIT 1`;
    if (next) await startRun(tx, who, next as never, key, {});
  }
}
