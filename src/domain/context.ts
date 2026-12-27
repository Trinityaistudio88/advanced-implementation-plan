import { PERSONAL_SCOPE, type Business, type Scope } from "./types";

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

export function scopeName(scope: Scope, businesses: readonly Business[], personalLabel: string): string {
  if (scope === PERSONAL_SCOPE) return personalLabel;
  return businesses.find((b) => b.id === scope)?.name ?? personalLabel;
}
