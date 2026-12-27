import { hasFeature, canUseMemoryCategory, type Feature } from "./entitlements";
import { isOutdated, canLearn, type LearningControls } from "./memory";
import type { MemoryRecord, Scope, Tier } from "./types";

/** Inputs are resolved from authenticated server-side session, membership and license rows. */
export interface AccessContext {
  customerId: string;
  workspaceId: string;
  sessionActive: boolean;
  membershipActive: boolean;
  license: { status: "active" | "pending" | "refunded" | "revoked" | "under_review"; tier: Tier };
  allowedScopes: readonly Scope[];
}

export interface ScopedRecord {
  customerId: string;
  workspaceId: string;
  scope: Scope;
}

export function authorizeRecord(
  context: AccessContext,
  record: ScopedRecord,
  feature: Feature,
): boolean {
  return (
    !!context.customerId &&
    !!context.workspaceId &&
    context.sessionActive &&
    context.membershipActive &&
    context.license.status === "active" &&
    record.customerId === context.customerId &&
    record.workspaceId === context.workspaceId &&
    context.allowedScopes.includes(record.scope) &&
    hasFeature(context.license.tier, feature)
  );
}

export interface OwnedMemory extends ScopedRecord {
  memory: MemoryRecord;
}

/** Only explicit, fresh, confirmed, non-sensitive memory reaches ordinary context retrieval.
 * Sensitive memory needs a separate purpose-bound authorization pathway, never this function. */
export function eligibleMemory(
  context: AccessContext,
  requestedScope: Scope,
  records: readonly OwnedMemory[],
  controls: LearningControls,
  now: number,
): MemoryRecord[] {
  return records
    .filter((row) => {
      const m = row.memory;
      const datesValid =
        Number.isFinite(Date.parse(m.updatedAt)) &&
        (m.reviewedAt === null || Number.isFinite(Date.parse(m.reviewedAt)));
      return (
        Number.isFinite(now) &&
        datesValid &&
        row.scope === requestedScope &&
        m.scope === row.scope &&
        authorizeRecord(context, row, "memory.basic") &&
        canUseMemoryCategory(context.license.tier, m.category) &&
        canLearn(controls, m.category) &&
        !m.archived &&
        !m.sensitive &&
        m.consent === "explicit" &&
        m.status === "confirmed" &&
        m.provenance !== "inferred" &&
        !isOutdated(m, now)
      );
    })
    .map((row) => row.memory);
}
