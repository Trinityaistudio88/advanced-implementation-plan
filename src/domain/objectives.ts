/** A long-running objective. It is finished only when every success criterion points at a
 * completed run; a model's summary can never close it. */
export interface Criterion {
  text: string;
  runId: string | null;
  metAt: string | null;
}

export const OBJECTIVE_LIMITS = { criteria: 10, workflows: 10, text: 300, open: 25 };

const text = (v: unknown): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= OBJECTIVE_LIMITS.text;

export function newCriteria(raw: unknown): Criterion[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > OBJECTIVE_LIMITS.criteria) return null;
  if (!raw.every(text)) return null;
  return raw.map((t) => ({ text: t.trim(), runId: null, metAt: null }));
}

export const progress = (criteria: Criterion[]) => ({
  met: criteria.filter((c) => c.runId).length,
  total: criteria.length,
});

export const canComplete = (criteria: Criterion[]) =>
  criteria.length > 0 && criteria.every((c) => !!c.runId);
