/** Deterministic, auditable personal intelligence. Nothing here authorizes execution. */
export type PersonalNote = { id: string; content: string };
export type ReviewEdge = { id: string; source_id: string; target_id: string; relation: string };
export type MemoryReview = {
  id: string;
  sourceId: string;
  targetId: string;
  reason: "contradiction" | "duplicate";
  source: string;
  target: string;
};
export function reviewMemory(notes: PersonalNote[], edges: ReviewEdge[]): MemoryReview[] {
  const visible = notes.slice(0, 100);
  const byId = new Map(visible.map((n) => [n.id, n]));
  const reviews: MemoryReview[] = [];
  const seen = new Set<string>();
  const add = (a: PersonalNote, b: PersonalNote, reason: MemoryReview["reason"]) => {
    if (a.id === b.id) return;
    const pair = [a.id, b.id].sort().join(":");
    if (seen.has(pair)) return;
    seen.add(pair);
    reviews.push({
      id: pair,
      sourceId: a.id,
      targetId: b.id,
      reason,
      source: a.content.slice(0, 1200),
      target: b.content.slice(0, 1200),
    });
  };
  // Contradictions are owner-declared links, not claims inferred from prose.
  for (const edge of edges.slice(0, 200)) {
    const a = byId.get(edge.source_id),
      b = byId.get(edge.target_id);
    if (edge.relation === "contradicts" && a && b) add(a, b, "contradiction");
  }
  const normalized = new Map<string, PersonalNote>();
  for (const n of visible) {
    const key = n.content.trim().replace(/\s+/g, " ").toLowerCase();
    if (!key) continue;
    const existing = normalized.get(key);
    if (existing) add(existing, n, "duplicate");
    else normalized.set(key, n);
  }
  return reviews.slice(0, 20);
}
export type FocusTask = {
  id: string;
  title: string;
  due_at: string | Date | null;
  created_at: string | Date;
};
export type FocusApproval = { id: string; title: string; created_at: string | Date };
export type FocusReason = "overdue" | "due_today" | "approval" | "due_week" | "unscheduled";
export type FocusItem = { id: string; title: string; reason: FocusReason; at: string | null };
const day = 86400000;
export function rankFocus(tasks: FocusTask[], approvals: FocusApproval[], now: Date): FocusItem[] {
  const time = now.getTime();
  const ranked: { item: FocusItem; rank: number; order: number }[] = [];
  for (const task of tasks) {
    const due = task.due_at === null ? null : new Date(task.due_at).getTime();
    if (due !== null && (!Number.isFinite(due) || due > time + 7 * day)) continue;
    const reason =
      due === null
        ? "unscheduled"
        : due <= time
          ? "overdue"
          : due <= time + day
            ? "due_today"
            : "due_week";
    ranked.push({
      item: {
        id: task.id,
        title: task.title,
        reason,
        at: due === null ? null : new Date(due).toISOString(),
      },
      rank: reason === "overdue" ? 0 : reason === "due_today" ? 1 : reason === "due_week" ? 3 : 4,
      order: due ?? new Date(task.created_at).getTime(),
    });
  }
  for (const approval of approvals) {
    const order = new Date(approval.created_at).getTime();
    if (!Number.isFinite(order)) continue;
    ranked.push({
      item: {
        id: approval.id,
        title: approval.title,
        reason: "approval",
        at: new Date(order).toISOString(),
      },
      rank: 2,
      order,
    });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank || a.order - b.order || a.item.id.localeCompare(b.item.id))
    .slice(0, 10)
    .map((r) => r.item);
}
