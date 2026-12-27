import type { MemoryCategory, MemoryRecord, MemorySuggestion } from "./types";

export interface LearningControls {
  paused: boolean;
  disabledCategories: MemoryCategory[];
}

/** A suggestion can only become memory when learning is on for its category. */
export function canLearn(controls: LearningControls, category: MemoryCategory): boolean {
  return !controls.paused && !controls.disabledCategories.includes(category);
}

/** Accepting a suggestion is the customer confirming it, so it is stored as a confirmed fact. */
export function acceptSuggestion(s: MemorySuggestion, id: string, now: string): MemoryRecord {
  return {
    id,
    category: s.category,
    content: s.content,
    status: "confirmed",
    source: { en: "You approved this suggestion", es: "Aprobaste esta sugerencia" },
    updatedAt: now,
    confidence: "high",
    scope: s.scope,
    archived: false,
  };
}

/** Anything the assistant noticed on its own stays "inferred" until the customer confirms it. */
export function confirmMemory(m: MemoryRecord, now: string): MemoryRecord {
  return { ...m, status: "confirmed", confidence: "high", updatedAt: now };
}

/** Editing a memory means the customer wrote it, which makes it a confirmed fact. */
export function editMemory(m: MemoryRecord, content: string, now: string): MemoryRecord {
  return {
    ...m,
    content,
    status: "confirmed",
    confidence: "high",
    source: { en: "Edited by you", es: "Editado por ti" },
    updatedAt: now,
  };
}

export function splitByStatus(records: readonly MemoryRecord[]) {
  const active = records.filter((r) => !r.archived);
  return {
    confirmed: active.filter((r) => r.status === "confirmed"),
    inferred: active.filter((r) => r.status === "inferred"),
  };
}
