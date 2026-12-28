import type { Lang, MemoryCategory, MemoryRecord, MemorySuggestion } from "./types";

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
    provenance: "confirmed_fact",
    sensitive: false,
    consent: "explicit",
    retention: "until_deleted",
    reviewedAt: now,
    source: { en: "You approved this suggestion", es: "Aprobaste esta sugerencia" },
    updatedAt: now,
    confidence: "high",
    scope: s.scope,
    archived: false,
  };
}

/** Anything the assistant noticed on its own stays "inferred" until the customer confirms it. */
export function confirmMemory(m: MemoryRecord, now: string): MemoryRecord {
  return {
    ...m,
    status: "confirmed",
    provenance: "confirmed_fact",
    consent: "explicit",
    confidence: "high",
    updatedAt: now,
    reviewedAt: now,
  };
}

/** Editing a memory means the customer wrote it, which makes it a confirmed fact. */
export function editMemory(m: MemoryRecord, content: string, now: string): MemoryRecord {
  return {
    ...m,
    content,
    status: "confirmed",
    provenance: "user_supplied",
    consent: "explicit",
    reviewedAt: now,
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

/** The six kinds of origin a customer can tell apart. "suggestion" applies to pending suggestions, not stored memories. */
export type MemoryOrigin =
  "confirmed_fact" | "user_supplied" | "authorized_source" | "inferred" | "suggestion" | "outdated";

export const ORIGIN_LABEL: Record<MemoryOrigin, string> = {
  confirmed_fact: "Confirmed by you",
  user_supplied: "Told by you",
  authorized_source: "From an authorized source",
  inferred: "Inferred — not confirmed",
  suggestion: "Unconfirmed suggestion",
  outdated: "May be outdated",
};

export const ORIGIN_WHY: Record<MemoryOrigin, string> = {
  confirmed_fact: "You confirmed this, so Trinity treats it as a fact until you change it.",
  user_supplied: "You wrote this yourself, so Trinity treats it as a fact until you change it.",
  authorized_source: "It came from a source you connected and authorized Trinity to read.",
  inferred:
    "Trinity noticed a pattern and is guessing. It is not used as a fact until you confirm it.",
  suggestion: "Trinity is asking whether to remember this. Nothing is stored until you decide.",
  outdated: "It has not been confirmed or changed for a long time and may no longer be true.",
};

/** A fact that nobody has touched for this long is flagged for review, never silently trusted. */
export const OUTDATED_AFTER_DAYS = 180;

export function isOutdated(m: MemoryRecord, now: number): boolean {
  const last = Math.max(
    new Date(m.updatedAt).getTime(),
    m.reviewedAt ? new Date(m.reviewedAt).getTime() : 0,
  );
  return now - last > OUTDATED_AFTER_DAYS * 24 * 3600000;
}

export function memoryOrigin(m: MemoryRecord, now: number): MemoryOrigin {
  if (m.provenance === "inferred") return "inferred";
  return isOutdated(m, now) ? "outdated" : m.provenance;
}

/** Keeping a memory after looking at it resets its review clock without changing what it says. */
export function reviewMemory(m: MemoryRecord, now: string): MemoryRecord {
  return { ...m, reviewedAt: now };
}

export function searchMemories(
  records: readonly MemoryRecord[],
  query: string,
  lang: Lang,
): MemoryRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...records];
  const text = (m: MemoryRecord) =>
    [m.content, m.source]
      .map((v) => (typeof v === "string" ? v : v[lang]))
      .join(" ")
      .toLowerCase();
  return records.filter((m) => text(m).includes(q));
}
