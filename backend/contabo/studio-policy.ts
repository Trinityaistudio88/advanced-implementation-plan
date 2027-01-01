import { dependencyIssues } from "../../src/domain/workflow/plugin-dependencies";
import { provenance, signedSkillMatches } from "./plugin-provenance";
import type { PluginManifest } from "../../src/domain/workflow/plugin";
import { packageStates } from "./plugin-state";
import type { SQL } from "bun";
import { hasFeature } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import type { OperationIdentity } from "./operations";

export const studioLimits = (tier: Tier) =>
  tier === "omni" ? { workflows: 50, runsPerDay: 500 } : { workflows: 10, runsPerDay: 100 };

export async function lockWorkspace(tx: SQL, who: OperationIdentity) {
  const [w] =
    await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE id=${who.workspace_id}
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

/** A compiled skill is a copy of its steps plus a provenance reference. Revoked plugin
 * references must not authorize another execution of that copy. Ordinary owner skills
 * retain their existing archive semantics. This check is scoped by the caller's RLS transaction. */
export async function pluginSkillRevoked(tx: SQL, definition: unknown) {
  const value = typeof definition === "string" ? JSON.parse(definition) : definition;
  if (!Array.isArray(value?.skills) || !value.skills.length) return false;
  const serialized = JSON.stringify(value);
  const rows =
    await tx`SELECT p.id,p.enabled,s.archived_at,s.name,pv.manifest,v.definition AS skill_definition
    FROM jsonb_array_elements(${serialized}::text::jsonb->'skills') AS ref
    JOIN workflow_skills s ON s.id::text=ref->>'id' JOIN plugins p ON p.id=s.plugin_id
    JOIN plugin_versions pv ON pv.plugin_id=p.id AND pv.version=p.version
    LEFT JOIN workflow_skill_versions v ON v.skill_id=s.id AND v.version::text=ref->>'version'`;
  if (!rows.length) return false;
  if (
    rows.some(
      (r: { enabled: boolean; archived_at: unknown }) => !r.enabled || r.archived_at !== null,
    )
  )
    return true;
  const installed = await packageStates(tx);
  return rows.some(
    (r: { id: string; name: string; manifest: unknown; skill_definition: unknown }) => {
      const p = installed.find((p) => p.id === r.id);
      if (!p || p.trusted === false || dependencyIssues(p, installed).length > 0) return true;
      const manifest = (
        typeof r.manifest === "string" ? JSON.parse(r.manifest) : r.manifest
      ) as PluginManifest;
      return (
        provenance(manifest).status === "verified" &&
        !signedSkillMatches(
          manifest,
          r.name,
          typeof r.skill_definition === "string"
            ? JSON.parse(r.skill_definition)
            : r.skill_definition,
        )
      );
    },
  );
}

/** Called by the service that owns the effect while holding its workspace lock. Ordinary
 * requests have no Studio link. A linked request can only be created during its current lease. */
export async function allowInvocation(tx: SQL, requestId: string, kind: "action" | "agent" | "ai") {
  const [link] =
    await tx`SELECT i.kind,i.status,i.lease_owner AS owner,r.lease_owner,r.status AS run_status,r.lease_expires_at>now() AS live_lease,
    i.generation,r.generation AS current_generation,w.enabled,w.archived_at,effective_workspace_tier(s.tier,s.license_expires_at) AS tier,s.paused,v.definition
    FROM workflow_invocations i JOIN workflow_runs r ON r.id=i.run_id
    JOIN workflows w ON w.id=r.workflow_id JOIN workspaces s ON s.id=r.workspace_id
    JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version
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
      canExecuteStudio(link) &&
      !(await pluginSkillRevoked(tx, link.definition)))
  );
}

/** Child jobs may run independently of Studio's polling lease, but not its lifetime or
 * current entitlement. Ordinary standalone actions/missions continue to work unchanged. */
export async function allowChild(tx: SQL, requestId: string) {
  const [link] =
    await tx`SELECT r.status AS run_status,i.generation,r.generation AS current_generation,
    w.enabled,w.archived_at,effective_workspace_tier(s.tier,s.license_expires_at) AS tier,s.paused,v.definition
    FROM workflow_invocations i JOIN workflow_runs r ON r.id=i.run_id
    JOIN workflows w ON w.id=r.workflow_id JOIN workspaces s ON s.id=r.workspace_id
    JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version
    WHERE i.request_id=${requestId}`;
  return (
    !link ||
    (["queued", "running", "waiting"].includes(link.run_status) &&
      link.generation === link.current_generation &&
      link.enabled &&
      !link.archived_at &&
      canExecuteStudio(link) &&
      !(await pluginSkillRevoked(tx, link.definition)))
  );
}
