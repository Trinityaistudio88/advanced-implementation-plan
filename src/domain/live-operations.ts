/** Shared, bounded contract for editing approved workspace items. Approval history is immutable. */
export type OperationScope = "personal" | "business";
export type OperationKind = "task" | "goal" | "reminder";
export type OperationItem = {
  id: string;
  scope: OperationScope;
  kind: OperationKind;
  title: string;
  due_at: string | null;
  completed_at: string | null;
};
export type OperationUpdate = {
  id: string;
  scope: OperationScope;
  title?: string;
  dueAt?: string | null;
  completed?: boolean;
};
export const OPERATION_TITLE_LIMIT = 380;
export function parseOperationUpdate(value: unknown): OperationUpdate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  if (Object.keys(o).some((k) => !["id", "scope", "title", "dueAt", "completed"].includes(k)))
    return null;
  if (
    typeof o["id"] !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(o["id"])
  )
    return null;
  if (o["scope"] !== "personal" && o["scope"] !== "business") return null;
  const patch: OperationUpdate = { id: o["id"], scope: o["scope"] };
  if ("title" in o) {
    if (
      typeof o["title"] !== "string" ||
      !o["title"].trim() ||
      o["title"].trim().length > OPERATION_TITLE_LIMIT ||
      /[\r\n]/.test(o["title"])
    )
      return null;
    patch.title = o["title"].trim();
  }
  if ("dueAt" in o) {
    if (
      o["dueAt"] !== null &&
      (typeof o["dueAt"] !== "string" || !Number.isFinite(Date.parse(o["dueAt"])))
    )
      return null;
    patch.dueAt = o["dueAt"] === null ? null : new Date(o["dueAt"] as string).toISOString();
  }
  if ("completed" in o) {
    if (typeof o["completed"] !== "boolean") return null;
    patch.completed = o["completed"];
  }
  return Object.keys(patch).length > 2 ? patch : null;
}
export function summarizeOperations(items: readonly OperationItem[], now: number) {
  const open = items.filter((item) => !item.completed_at);
  const due = open.filter((item) => item.due_at && Date.parse(item.due_at) <= now);
  return { open: open.length, overdue: due.length, completed: items.length - open.length };
}
