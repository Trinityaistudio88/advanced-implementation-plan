import type { SQL } from "bun";
import { hasFeature } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import type { OperationIdentity } from "./operations";

export const studioLimits = (tier: Tier) =>
  tier === "omni" ? { workflows: 50, runsPerDay: 500 } : { workflows: 10, runsPerDay: 100 };

export async function lockWorkspace(tx: SQL, who: OperationIdentity) {
  const [w] = await tx`SELECT tier,paused FROM workspaces WHERE id=${who.workspace_id}
    AND customer_id=${who.customer_id} FOR UPDATE`;
  return w as { tier: Tier | null; paused: boolean } | undefined;
}

export function canExecuteStudio(w: Awaited<ReturnType<typeof lockWorkspace>>) {
  return !!w?.tier && !w.paused && hasFeature(w.tier, "automation.builder");
}

/** Call under the workspace lock, including scheduled and signed-hook admissions. */
export async function overQuota(tx: SQL, tier: Tier) {
  const [today] =
    await tx`SELECT count(*)::int AS n FROM workflow_runs WHERE created_at>now()-interval '1 day'`;
  return today.n >= studioLimits(tier).runsPerDay;
}

/** Called by the service that owns the effect while holding its workspace lock. Ordinary
 * requests have no Studio link. A linked request can only be created during its current lease. */
export async function allowInvocation(tx: SQL, requestId: string, kind: "action" | "agent" | "ai") {
  const [link] =
    await tx`SELECT i.kind,i.status,i.lease_owner AS owner,r.lease_owner,r.status AS run_status,r.lease_expires_at>now() AS live_lease,
    i.generation,r.generation AS current_generation,w.enabled,w.archived_at,s.tier,s.paused
    FROM workflow_invocations i JOIN workflow_runs r ON r.id=i.run_id
    JOIN workflows w ON w.id=r.workflow_id JOIN workspaces s ON s.id=r.workspace_id
    WHERE i.request_id=${requestId}`;
  return (
    !link ||
    (link.kind === kind &&
      link.status === "reserved" &&
      link.run_status === "running" &&
      link.live_lease &&
      link.owner === link.lease_owner &&
      link.generation === link.current_generation &&
      link.enabled &&
      !link.archived_at &&
      canExecuteStudio(link))
  );
}

/** Child jobs may run independently of Studio's polling lease, but not its lifetime or
 * current entitlement. Ordinary standalone actions/missions continue to work unchanged. */
export async function allowChild(tx: SQL, requestId: string) {
  const [link] =
    await tx`SELECT r.status AS run_status,i.generation,r.generation AS current_generation,
    w.enabled,w.archived_at,s.tier,s.paused
    FROM workflow_invocations i JOIN workflow_runs r ON r.id=i.run_id
    JOIN workflows w ON w.id=r.workflow_id JOIN workspaces s ON s.id=r.workspace_id
    WHERE i.request_id=${requestId}`;
  return (
    !link ||
    (["queued", "running", "waiting"].includes(link.run_status) &&
      link.generation === link.current_generation &&
      link.enabled &&
      !link.archived_at &&
      canExecuteStudio(link))
  );
}
