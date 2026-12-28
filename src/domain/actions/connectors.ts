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
  /** Where the owner gets the access token, in one plain sentence. */
  setup: string;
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
    setup:
      "Create a fine-grained token at github.com/settings/tokens for only the repositories you choose.",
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
      read_file: op(
        "read",
        "GET",
        "/repos/{owner}/{repo}/contents/{path}",
        "Read one small text file",
        ["owner", "repo", "path"],
        ["ref"],
      ),
      open_issues: op(
        "read",
        "GET",
        "/repos/{owner}/{repo}/issues",
        "Short list of open issues and pull requests",
        ["owner", "repo"],
      ),
      open_pull_request: op(
        "change",
        "POST",
        "/repos/{owner}/{repo}/pulls",
        "Put up to three files on a new branch and open a pull request (never merges)",
        ["owner", "repo", "path", "content", "title"],
        ["body", "path2", "content2", "path3", "content3"],
      ),
    },
  },
  slack: {
    label: "Slack",
    setup:
      "Create an app at api.slack.com/apps, add channel read and write scopes, and copy its bot token.",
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
    setup:
      "Create an integration at notion.so/my-integrations, copy its secret and share your pages with it.",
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
    setup: "Message @BotFather, create a bot and copy the token it gives you.",
    origin: "https://api.telegram.org",
    auth: "path",
    operations: {
      get_updates: op("read", "GET", "/getUpdates", "Read messages sent to your bot"),
      send_message: op("change", "POST", "/sendMessage", "Send a message", ["chat_id", "text"]),
    },
  },
  discord: {
    label: "Discord",
    setup: "Create a bot at discord.com/developers, invite it to your server and copy its token.",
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
    setup: "Use Connect Google; no token is needed.",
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
      unread_mail: op(
        "read",
        "GET",
        "/gmail/v1/users/me/messages",
        "Sender, subject and preview of recent unread email",
      ),
      agenda: op(
        "read",
        "GET",
        "/calendar/v3/calendars/primary/events",
        "Calendar events in the next 24 hours",
      ),
    },
  },
  gohighlevel: {
    label: "GoHighLevel",
    setup:
      "In your sub-account, open Settings, Private Integrations, allow contacts and copy the token.",
    origin: "https://services.leadconnectorhq.com",
    auth: "bearer",
    headers: { version: "v3", accept: "application/json" },
    operations: {
      find_contact: op("read", "GET", "/contacts/lookup", "Find a contact by email", [
        "locationId",
        "email",
      ]),
      create_contact: op(
        "change",
        "POST",
        "/contacts/",
        "Create a contact",
        ["locationId", "email"],
        ["firstName", "lastName", "phone"],
      ),
    },
  },
  hubspot: {
    label: "HubSpot",
    setup:
      "In HubSpot, open Settings, Integrations, Private apps, allow contacts and copy the token.",
    origin: "https://api.hubapi.com",
    auth: "bearer",
    operations: {
      list_contacts: op(
        "read",
        "GET",
        "/crm/v3/objects/contacts",
        "List contacts",
        [],
        ["limit", "after"],
      ),
      create_contact: op(
        "change",
        "POST",
        "/crm/v3/objects/contacts",
        "Create a contact",
        ["email"],
        ["firstname", "lastname", "phone"],
      ),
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
  if (provider === "hubspot") return { properties: a };
  if (name === "create_event")
    return { summary: a["summary"], start: { dateTime: a["start"] }, end: { dateTime: a["end"] } };
  return a;
}

/** Text longer than this may have been cut on its way through a workflow, so it is refused. */
export const FILE_LIMIT = 3500;

/** A file a pull request may write. Repository automation is excluded: a changed CI file runs
 * with the repository's secrets as soon as the request is opened. */
export function writablePath(path: string) {
  const parts = path.split("/");
  return (
    path.length <= 200 &&
    parts.every((p) => p && p !== "." && p !== "..") &&
    !/^\.(github|circleci|gitlab)/i.test(parts[0]!)
  );
}

/** The file and content argument names of one pull request. */
export const FILE_SLOTS = ["", "2", "3"] as const;

function writableFiles(values: Record<string, string>) {
  const seen = new Set<string>();
  return FILE_SLOTS.every((slot) => {
    const path = values["path" + slot];
    const content = values["content" + slot];
    if (path === undefined && content === undefined) return true;
    if (!path || !content || !writablePath(path) || seen.has(path)) return false;
    seen.add(path);
    return content.length <= FILE_LIMIT;
  });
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
  if (provider === "github" && name === "open_pull_request" && !writableFiles(values)) return null;
  let invalid = false;
  const path = operation.path.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key]!;
    delete values[key];
    // Dot segments would be normalized into a different endpoint.
    if (/^\.\.?$/.test(value)) invalid = true;
    if (key !== "path") return encodeURIComponent(value);
    const parts = value.split("/");
    if (parts.some((p) => !p || /^\.\.?$/.test(p))) invalid = true;
    return parts.map(encodeURIComponent).join("/");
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
