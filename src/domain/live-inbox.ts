import type { OperationScope } from "./live-operations";
import type { InboxPreferences } from "./quiet-hours";

export type InboxNotice = {
  id: string;
  scope: OperationScope;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
};
export type LiveInboxSnapshot = {
  notifications: InboxNotice[];
  unread: number;
  held: number;
  preferences: InboxPreferences;
  emailAvailable: boolean;
  push: { publicKey: string | null; devices: number };
};
export type ActivitySnapshot = {
  plans: {
    id: string;
    title: string;
    status: "pending" | "approved" | "rejected";
    created_at: string;
  }[];
  completed: { id: string; title: string; completed_at: string }[];
  runs: { id: string; title: string; executed_at: string }[];
};
export type HistoryEntry = {
  id: string;
  title: string;
  kind: "pending" | "approved" | "rejected" | "completed" | "routine";
  at: string;
};
export function projectActivity(data: ActivitySnapshot): HistoryEntry[] {
  return [
    ...data.plans.map((p): HistoryEntry => ({
      id: "plan:" + p.id,
      title: p.title,
      kind: p.status,
      at: p.created_at,
    })),
    ...data.completed.map((p): HistoryEntry => ({
      id: "item:" + p.id,
      title: p.title,
      kind: "completed",
      at: p.completed_at,
    })),
    ...data.runs.map((p): HistoryEntry => ({
      id: "run:" + p.id,
      title: p.title,
      kind: "routine",
      at: p.executed_at,
    })),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id))
    .slice(0, 100);
}
