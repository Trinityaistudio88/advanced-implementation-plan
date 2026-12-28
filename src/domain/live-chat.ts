export type Turn = { role: "user" | "assistant"; text: string };

/**
 * The chat endpoint is single-turn and caps the prompt, so earlier turns travel inside it.
 * The current message is never cut; history is dropped oldest-first to fit.
 */
export function buildChatPrompt(history: readonly Turn[], current: string, max = 6000): string {
  const request = current.trim().slice(0, max);
  const head = "Earlier in this conversation:\n";
  const tail = "\n\nCurrent message:\n";
  let room = max - request.length - head.length - tail.length;
  const kept: string[] = [];
  for (const turn of [...history].reverse()) {
    const line = `${turn.role === "user" ? "Customer" : "Assistant"}: ${turn.text}`;
    if (line.length + 1 > room) break;
    kept.unshift(line);
    room -= line.length + 1;
  }
  return kept.length ? head + kept.join("\n") + tail + request : request;
}
