import { publicUrl } from "../actions/network";

export interface ConfigServer {
  name: string;
  url: string;
  secret?: string;
}

/** Reads the common `{"mcpServers": {...}}` file. Local command servers are reported, never run. */
export function parseMcpConfig(text: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const servers = (raw as { mcpServers?: unknown } | null)?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) return null;
  const accepted: ConfigServer[] = [];
  const refused: { name: string; reason: "local_command" | "invalid_url" }[] = [];
  for (const [name, value] of Object.entries(servers).slice(0, 20)) {
    const s = (value ?? {}) as { url?: unknown; command?: unknown; headers?: unknown };
    if (s.command !== undefined) {
      refused.push({ name, reason: "local_command" });
      continue;
    }
    const url = publicUrl(s.url);
    if (!url) {
      refused.push({ name, reason: "invalid_url" });
      continue;
    }
    const auth = (s.headers as Record<string, unknown> | undefined)?.["Authorization"];
    const secret = typeof auth === "string" ? auth.replace(/^Bearer\s+/i, "") : "";
    accepted.push({ name: name.slice(0, 80), url: url.href, ...(secret ? { secret } : {}) });
  }
  return { accepted, refused };
}
