import type {
  OperationItem,
  OperationKind,
  OperationScope,
  OperationUpdate,
} from "@/domain/live-operations";
import { OPERATION_TITLE_LIMIT } from "@/domain/live-operations";
import { isLive, setState } from "@/store/store";
import { PERSONAL_SCOPE, type WorkspaceItem } from "@/domain/types";
import { LIVE_BUSINESS_ID } from "./adapter";
import { callApi } from "../api";

function toWorkspaceItem(item: OperationItem, order: number): WorkspaceItem {
  return {
    id: item.id,
    scope: item.scope === "business" ? LIVE_BUSINESS_ID : PERSONAL_SCOPE,
    category: item.kind === "goal" ? "goals" : "tasks",
    title: item.title,
    status: item.completed_at ? "done" : "open",
    order,
    ...(item.due_at ? { date: item.due_at } : {}),
  };
}
function requireLive() {
  if (!isLive()) throw new Error("authentication_required");
}
/** The board never commits a local edit before the API accepts it. */
export const liveOperations = {
  async list(scope: OperationScope): Promise<OperationItem[]> {
    requireLive();
    const result = await callApi("operations?scope=" + scope);
    const items = (result.items as OperationItem[]).filter((item) => item.scope === scope);
    const localScope = scope === "business" ? LIVE_BUSINESS_ID : PERSONAL_SCOPE;
    setState((s) => ({
      items: [
        ...s.items.filter((item) => item.scope !== localScope),
        ...items.map(toWorkspaceItem),
      ],
    }));
    return items;
  },
  async create(scope: OperationScope, kind: OperationKind, title: string, dueAt: string | null) {
    requireLive();
    const clean = title.trim();
    if (!clean || clean.length > OPERATION_TITLE_LIMIT || /[\r\n]/.test(clean))
      throw new Error("invalid_title");
    if (kind === "reminder" && !dueAt) throw new Error("invalid_due_date");
    const { plan } = await callApi("operations/plan", {
      requestId: crypto.randomUUID(),
      scope,
      command: kind + ": " + clean,
      dueAt,
    });
    // The customer's explicit Add action authorizes this exact bounded item.
    await callApi("operations/decision", { id: plan.id, approve: true });
  },
  async update(patch: OperationUpdate): Promise<OperationItem> {
    requireLive();
    const { item } = await callApi("operations/update", patch);
    const saved = item as OperationItem;
    setState((s) => ({
      items: s.items.map((row) =>
        row.id === saved.id &&
        row.scope === (saved.scope === "business" ? LIVE_BUSINESS_ID : PERSONAL_SCOPE)
          ? toWorkspaceItem(saved, row.order)
          : row,
      ),
    }));
    return saved;
  },
};
