/** Checks every request shares, so no route has to repeat them. */
import { createHash, timingSafeEqual } from "node:crypto";

/** API bodies are JSON objects or absent. Anything else is the caller's mistake and must not be
 * reported, or counted, as a server fault. */
export async function hasUsableBody(req: Request): Promise<boolean> {
  if (req.method === "GET" || req.method === "HEAD" || !req.body) return true;
  const text = await req.clone().text();
  if (!text) return true;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

/** Compares without revealing through timing how much of a guess was right. */
export function sameSecret(given: string, expected: string) {
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/** Postgres cannot store U+0000 in text (22021) or jsonb (22P05). That is bad input from the
 * caller, not an outage, and every route shares this one answer. */
export function unstorableText(error: unknown) {
  return ["22021", "22P05"].includes(String((error as { errno?: unknown })?.errno));
}

/** One log line for an unexpected failure. Messages, bodies, queries and identifiers are left out:
 * any of them can carry customer data. */
export function failureRecord(error: unknown, req: Request, id: string) {
  const e = error as { name?: unknown; code?: unknown; errno?: unknown };
  return JSON.stringify({
    event: "request_failed",
    id,
    method: req.method,
    path: new URL(req.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id"),
    error: String(e?.name ?? "unknown").slice(0, 60),
    code: String(e?.errno ?? e?.code ?? "").slice(0, 60) || undefined,
  });
}
