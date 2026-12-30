import { publicUrl } from "../actions/network";

export interface ConfigServer {
  name: string;
  url: string;
  secret?: string;
}
export type ImportRefusal =
  | "local_command"
  | "invalid_url"
  | "unsupported_configuration"
  | "unsupported_auth"
  | "invalid_name"
  | "duplicate_entry"
  | "disabled_entry";
export const MCP_IMPORT_LIMIT = 20;
export const MCP_IMPORT_CHARACTERS = 64_000;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Only the supported remote HTTPS subset is imported. No environment expansion, hidden
 * header forwarding, or command execution. Oversize configurations are refused, not truncated. */
export function parseMcpConfig(text: string) {
  if (text.length > MCP_IMPORT_CHARACTERS) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!record(raw) || !record(raw["mcpServers"])) return null;
  const servers = Object.entries(raw["mcpServers"]);
  if (!servers.length || servers.length > MCP_IMPORT_LIMIT) return null;
  const accepted: ConfigServer[] = [];
  const refused: { name: string; reason: ImportRefusal }[] = [];
  const seen = new Set<string>();
  for (const [rawName, value] of servers) {
    const name = rawName.trim();
    const refuse = (reason: ImportRefusal) => refused.push({ name: name.slice(0, 80), reason });
    if (!name || name.length > 80 || /[\r\n\t]/.test(name)) {
      refuse("invalid_name");
      continue;
    }
    if (!record(value)) {
      refuse("unsupported_configuration");
      continue;
    }
    if (
      Object.hasOwn(value, "command") ||
      Object.hasOwn(value, "args") ||
      Object.hasOwn(value, "env")
    ) {
      refuse("local_command");
      continue;
    }
    if (value["disabled"] === true) {
      refuse("disabled_entry");
      continue;
    }
    if (
      Object.keys(value).some((key) => !["url", "headers", "type", "disabled"].includes(key)) ||
      (value["disabled"] !== undefined && value["disabled"] !== false) ||
      (value["type"] !== undefined &&
        (typeof value["type"] !== "string" ||
          !["http", "sse", "streamable-http"].includes(value["type"])))
    ) {
      refuse("unsupported_configuration");
      continue;
    }
    const url = publicUrl(value["url"], ["https:"]);
    // Credentials embedded in a query or fragment would enter the ordinary destination field.
    if (!url || url.search || url.hash) {
      refuse("invalid_url");
      continue;
    }
    let secret = "";
    const headers = value["headers"];
    if (headers !== undefined) {
      if (!record(headers)) {
        refuse("unsupported_auth");
        continue;
      }
      const pairs = Object.entries(headers);
      if (pairs.length > 1 || pairs.some(([key]) => key.toLowerCase() !== "authorization")) {
        refuse("unsupported_auth");
        continue;
      }
      if (pairs.length) {
        const auth = pairs[0]?.[1];
        const token =
          typeof auth === "string" ? /^Bearer[ \t]+([^\s]+)$/i.exec(auth)?.[1] : undefined;
        if (!token || token.length > 4000 || /\$\{|\{env:|<[^>]+>/.test(token)) {
          refuse("unsupported_auth");
          continue;
        }
        secret = token;
      }
    }
    const identity = JSON.stringify([name.toLowerCase(), url.href]);
    if (seen.has(identity)) {
      refuse("duplicate_entry");
      continue;
    }
    seen.add(identity);
    accepted.push({ name, url: url.href, ...(secret ? { secret } : {}) });
  }
  return { accepted, refused };
}
