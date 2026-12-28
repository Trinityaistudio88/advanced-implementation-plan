/** The one catalogue of app operations. Effects are declared here, never chosen by a model or
 * relabelled by a customer, so a change can never be run as a read. */
export interface Operation {
  description: string;
  effect: "read" | "change";
  method: "GET" | "POST";
  /** May contain {name} placeholders filled from arguments. */
  path: string;
  required: readonly string[];
  optional?: readonly string[];
  host?: string;
}
export interface Connector {
  label: string;
  origin: string;
  auth: "bearer" | "bot" | "path" | "google";
  headers?: Record<string, string>;
  operations: Record<string, Operation>;
}

const op = (
  effect: Operation["effect"],
  method: Operation["method"],
  path: string,
  description: string,
  required: string[] = [],
  optional: string[] = [],
): Operation => ({ effect, method, path, description, required, optional });

export const CONNECTORS = {
  github: {
    label: "GitHub",
    origin: "https://api.github.com",
    auth: "bearer",
    headers: { accept: "application/vnd.github+json", "user-agent": "trinity-one" },
    operations: {
      list_repositories: op("read", "GET", "/user/repos", "List your repositories"),
      list_issues: op(
        "read",
        "GET",
        "/repos/{owner}/{repo}/issues",
        "List issues",
        ["owner", "repo"],
        ["state"],
      ),
      create_issue: op(
        "change",
        "POST",
        "/repos/{owner}/{repo}/issues",
        "Open an issue",
        ["owner", "repo", "title"],
        ["body"],
      ),
      comment_issue: op(
        "change",
        "POST",
        "/repos/{owner}/{repo}/issues/{number}/comments",
        "Comment on an issue",
        ["owner", "repo", "number", "body"],
      ),
    },
  },
  slack: {
    label: "Slack",
    origin: "https://slack.com",
    auth: "bearer",
    operations: {
      list_channels: op("read", "GET", "/api/conversations.list", "List channels"),
      read_messages: op(
        "read",
        "GET",
        "/api/conversations.history",
        "Read a channel",
        ["channel"],
        ["limit"],
      ),
      post_message: op("change", "POST", "/api/chat.postMessage", "Post a message", [
        "channel",
        "text",
      ]),
    },
  },
  notion: {
    label: "Notion",
    origin: "https://api.notion.com",
    auth: "bearer",
    headers: { "notion-version": "2022-06-28" },
    operations: {
      search: op("read", "POST", "/v1/search", "Search pages", ["query"]),
      create_page: op("change", "POST", "/v1/pages", "Create a page", ["parent_page_id", "title"]),
    },
  },
  telegram: {
    label: "Telegram",
    origin: "https://api.telegram.org",
    auth: "path",
    operations: {
      get_updates: op("read", "GET", "/getUpdates", "Read messages sent to your bot"),
      send_message: op("change", "POST", "/sendMessage", "Send a message", ["chat_id", "text"]),
    },
  },
  discord: {
    label: "Discord",
    origin: "https://discord.com",
    auth: "bot",
    operations: {
      read_messages: op(
        "read",
        "GET",
        "/api/v10/channels/{channel}/messages",
        "Read a channel",
        ["channel"],
        ["limit"],
      ),
      send_message: op("change", "POST", "/api/v10/channels/{channel}/messages", "Send a message", [
        "channel",
        "content",
      ]),
    },
  },
  google: {
    label: "Google (Gmail, Calendar, Drive)",
    origin: "https://www.googleapis.com",
    auth: "google",
    operations: {
      search_mail: op(
        "read",
        "GET",
        "/gmail/v1/users/me/messages",
        "Search Gmail",
        ["q"],
        ["maxResults"],
      ),
      read_mail: op("read", "GET", "/gmail/v1/users/me/messages/{id}", "Read one email", ["id"]),
      send_mail: op("change", "POST", "/gmail/v1/users/me/messages/send", "Send an email", [
        "to",
        "subject",
        "text",
      ]),
      list_events: op(
        "read",
        "GET",
        "/calendar/v3/calendars/primary/events",
        "List calendar events",
        ["timeMin"],
        ["timeMax", "maxResults"],
      ),
      create_event: op(
        "change",
        "POST",
        "/calendar/v3/calendars/primary/events",
        "Create an event",
        ["summary", "start", "end"],
      ),
      search_files: op("read", "GET", "/drive/v3/files", "Search Drive", ["q"], ["pageSize"]),
    },
  },
} as const satisfies Record<string, Connector>;

export type Provider = keyof typeof CONNECTORS;
export const isProvider = (v: unknown): v is Provider =>
  typeof v === "string" && Object.hasOwn(CONNECTORS, v);

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/drive.metadata.readonly",
];

export interface BuiltRequest {
  url: string;
  method: "GET" | "POST";
  body?: unknown;
}

const base64url = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const header = (v: string) =>
  /^[\x20-\x7e]*$/.test(v)
    ? v
    : `=?UTF-8?B?${base64url(v).replaceAll("-", "+").replaceAll("_", "/")}?=`;

/** Provider-specific request bodies. Returns null when a value could break out of its field. */
function body(provider: Provider, name: string, a: Record<string, string>): unknown {
  if (provider === "notion" && name === "search") return { query: a["query"], page_size: 20 };
  if (provider === "notion")
    return {
      parent: { page_id: a["parent_page_id"] },
      properties: { title: { title: [{ text: { content: a["title"] } }] } },
    };
  if (name === "send_mail") {
    if (/[\r\n]/.test(a["to"]! + a["subject"]!)) return null;
    const mime = [
      `To: ${a["to"]}`,
      `Subject: ${header(a["subject"]!)}`,
      "Content-Type: text/plain; charset=UTF-8",
      "",
      a["text"],
    ].join("\r\n");
    return { raw: base64url(mime) };
  }
  if (name === "create_event")
    return { summary: a["summary"], start: { dateTime: a["start"] }, end: { dateTime: a["end"] } };
  return a;
}

/** Deterministic mapping from approved arguments to one HTTP request, or null if invalid. */
export function buildRequest(
  provider: Provider,
  name: string,
  args: Record<string, unknown>,
): BuiltRequest | null {
  const connector: Connector = CONNECTORS[provider];
  const operation = Object.hasOwn(connector.operations, name) ? connector.operations[name] : null;
  if (!operation) return null;
  const allowed = [...operation.required, ...(operation.optional ?? [])];
  const values: Record<string, string> = {};
  for (const [key, raw] of Object.entries(args)) {
    if (!allowed.includes(key) || (typeof raw !== "string" && typeof raw !== "number")) return null;
    values[key] = String(raw);
  }
  if (operation.required.some((k) => !values[k])) return null;
  let invalid = false;
  const path = operation.path.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key]!;
    delete values[key];
    // Dot segments would be normalized into a different endpoint.
    if (/^\.\.?$/.test(value)) invalid = true;
    return encodeURIComponent(value);
  });
  if (invalid) return null;
  const url = new URL(connector.origin + path);
  if (operation.method === "GET") {
    for (const [k, v] of Object.entries(values)) url.searchParams.set(k, v);
    return { url: url.href, method: "GET" };
  }
  const payload = body(provider, name, values);
  return payload === null ? null : { url: url.href, method: "POST", body: payload };
}
