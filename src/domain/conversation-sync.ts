import type { Conversation } from "./types";

/** Server summaries are authoritative for existence; only an exact active detail supplies full turns. */
export function reconcileHistory(
  summaries: readonly Conversation[],
  local: readonly Conversation[],
  activeId: string | null,
  detail: Conversation | null,
) {
  const conversations = summaries.map((row) =>
    detail && detail.id === row.id && detail.scope === row.scope && row.id === activeId
      ? detail
      : row,
  );
  const ids = new Set(conversations.map((row) => row.id));
  for (const row of local) {
    // Unsaved empty drafts exist only in this browser and must not be lost or duplicated.
    if (!row.messages.length && !ids.has(row.id)) {
      conversations.push(row);
      ids.add(row.id);
    }
  }
  return {
    conversations: conversations.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    activeConversationId: activeId && ids.has(activeId) ? activeId : null,
  };
}
