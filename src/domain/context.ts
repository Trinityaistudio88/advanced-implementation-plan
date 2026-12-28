import { maxBusinesses } from "./entitlements";
import { PERSONAL_SCOPE, type Business, type Scope, type Tier } from "./types";

export interface ActiveContext {
  mode: "personal" | "business";
  businessId: string | null;
}

export function activeScope(context: ActiveContext): Scope {
  return context.mode === "business" && context.businessId ? context.businessId : PERSONAL_SCOPE;
}

/**
 * Strict separation: a record is visible only inside the scope it belongs to.
 * Personal data never appears in a business, and one business never sees another.
 */
export function inScope<T extends { scope: Scope }>(records: readonly T[], scope: Scope): T[] {
  return records.filter((r) => r.scope === scope);
}

export function scopeName(
  scope: Scope,
  businesses: readonly Business[],
  personalLabel: string,
): string {
  if (scope === PERSONAL_SCOPE) return personalLabel;
  return businesses.find((b) => b.id === scope)?.name ?? personalLabel;
}

/**
 * The context a tier may keep open. A business that the tier no longer includes is
 * closed: the customer returns to the first included business, or to Personal.
 * Nothing is deleted; the business is available again after upgrading.
 */
export function contextForTier(
  context: ActiveContext,
  tier: Tier,
  businesses: readonly Business[],
): ActiveContext {
  if (context.mode !== "business") return context;
  const included = businesses.slice(0, maxBusinesses(tier));
  if (included.some((b) => b.id === context.businessId)) return context;
  const first = included[0];
  return first
    ? { mode: "business", businessId: first.id }
    : { mode: "personal", businessId: null };
}
