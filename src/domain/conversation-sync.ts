import type { Conversation } from "./types";

/** The server copy wins for every message it has. Messages only this device has (a safety command,
 * a failed send) keep their place, anchored after the message that preceded them. */
export function keepLocalMessages(server: Conversation, local: Conversation | undefined) {
  if (!local?.messages.some((m) => m.localOnly)) return server;
  const messages = [...server.messages];
  let next = 0;
  for (const message of local.messages) {
    const at = messages.findIndex((m) => m.id === message.id);
    if (at >= 0) next = at + 1;
    else if (message.localOnly) messages.splice(next++, 0, message);
  }
  return { ...server, messages };
}

/** Server summaries are authoritative for existence; only an exact active detail supplies full turns. */
export function reconcileHistory(
  summaries: readonly Conversation[],
  local: readonly Conversation[],
  activeId: string | null,
  detail: Conversation | null,
) {
  const conversations = summaries.map((row) =>
    keepLocalMessages(
      detail && detail.id === row.id && detail.scope === row.scope && row.id === activeId
        ? detail
        : row,
      local.find((c) => c.id === row.id && c.scope === row.scope),
    ),
  );
  const ids = new Set(conversations.map((row) => row.id));
  for (const row of local) {
    // Never-saved drafts exist only in this browser and must not be lost or duplicated.
    // A conversation holding any server message that vanished was deleted elsewhere.
    if (row.messages.every((m) => m.localOnly) && !ids.has(row.id)) {
      conversations.push(row);
      ids.add(row.id);
    }
  }
  return {
    conversations: conversations.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    activeConversationId: activeId && ids.has(activeId) ? activeId : null,
  };
}
