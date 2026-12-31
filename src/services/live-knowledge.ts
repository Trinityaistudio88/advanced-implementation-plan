import type { FocusItem, MemoryReview } from "@/domain/personal-intelligence";
import type { DocumentPassage } from "@/domain/document-passage";
import { callApi } from "@/integrations/api";
export type KnowledgeNote = { id: string; content: string; created_at: string };
export type KnowledgeEdge = {
  id: string;
  source_id: string;
  target_id: string;
  relation: string;
  source: string;
  target: string;
};
export type KnowledgeMatch = {
  id: string;
  excerpt: string;
  match: string;
  via: string | null;
  relation: string | null;
};
export type KnowledgeSuggestion = { id: string; excerpt: string; reason: "duplicate" | "related" };
export type Brief = {
  generatedAt: string;
  counts: {
    overdue: number;
    dueToday: number;
    dueWeek: number;
    unscheduled: number;
    approvals: number;
  };
  focus: FocusItem[];
  schedules: { id: string; title: string; next_at: string }[];
  due: { id: string; title: string; due_at: string; overdue: boolean }[];
  approvals: { id: string; title: string; created_at: string }[];
};
export const knowledgeService = {
  documents: (q: string): Promise<{ results: DocumentPassage[] }> =>
    callApi("knowledge/documents", { q }),
  load: (): Promise<{ notes: KnowledgeNote[]; edges: KnowledgeEdge[]; review: MemoryReview[] }> =>
    callApi("knowledge"),
  brief: (): Promise<Brief> => callApi("knowledge/brief"),
  scheduleBrief: (startAt: string, title: string) =>
    callApi("automation/create", {
      requestId: crypto.randomUUID(),
      scope: "personal",
      template: "daily_brief",
      title,
      cadenceHours: 24,
      startAt,
      approved: true,
      uniquePersonalBrief: true,
    }),
  cancelBrief: (id: string) => callApi("automation/cancel", { id }),
  link: (sourceId: string, targetId: string, relation: string) =>
    callApi("knowledge/link", { sourceId, targetId, relation, consent: true }),
  unlink: (id: string) => callApi("knowledge/unlink", { id }),
  suggest: (sourceId: string): Promise<{ results: KnowledgeSuggestion[] }> =>
    callApi("knowledge/suggest", { sourceId }),
  retrieve: (q: string): Promise<{ results: KnowledgeMatch[] }> =>
    callApi("knowledge/retrieve", { q }),
};
