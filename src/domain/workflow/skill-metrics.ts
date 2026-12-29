/** Compares saved versions of a skill using the runs that used them. It only proposes. */
export interface VersionRuns {
  version: number;
  completed: number;
  failed: number;
  seconds: number | null;
  tokens: number | null;
}
const MINIMUM = 3;
const rate = (v: VersionRuns) => v.completed / (v.completed + v.failed);

export function proposeRollback(rows: VersionRuns[]): number | null {
  const enough = rows.filter((r) => r.completed + r.failed >= MINIMUM);
  const latest = enough.reduce<VersionRuns | null>(
    (a, b) => (!a || b.version > a.version ? b : a),
    null,
  );
  if (!latest) return null;
  const better = enough
    .filter((r) => r.version < latest.version && rate(r) > rate(latest) + 0.2)
    .sort((a, b) => rate(b) - rate(a) || b.version - a.version)[0];
  return better?.version ?? null;
}
