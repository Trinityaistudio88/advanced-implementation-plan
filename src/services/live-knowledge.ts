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
  due: { id: string; title: string; due_at: string; overdue: boolean }[];
  approvals: { id: string; title: string; created_at: string }[];
};
export const knowledgeService = {
  documents: (q: string): Promise<{ results: DocumentPassage[] }> =>
    callApi("knowledge/documents", { q }),
  load: (): Promise<{ notes: KnowledgeNote[]; edges: KnowledgeEdge[] }> => callApi("knowledge"),
  brief: (): Promise<Brief> => callApi("knowledge/brief"),
  link: (sourceId: string, targetId: string, relation: string) =>
    callApi("knowledge/link", { sourceId, targetId, relation, consent: true }),
  unlink: (id: string) => callApi("knowledge/unlink", { id }),
  suggest: (sourceId: string): Promise<{ results: KnowledgeSuggestion[] }> =>
    callApi("knowledge/suggest", { sourceId }),
  retrieve: (q: string): Promise<{ results: KnowledgeMatch[] }> =>
    callApi("knowledge/retrieve", { q }),
};
