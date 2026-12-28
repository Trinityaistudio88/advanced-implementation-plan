import { FILE_LIMIT, FILE_SLOTS } from "../../../src/domain/actions/connectors";
import { ActionError } from "./contract";

/** Operations that need several provider calls but are approved as one, with exact values. */
export type Call = (method: string, path: string, body?: unknown) => Promise<Reply>;
export interface Reply {
  status: number;
  json: Record<string, unknown> & { [index: number]: unknown };
}
type Args = Record<string, string>;

const refused = (reply: Reply, changed: boolean) =>
  // Once something was written, a later failure leaves a state only a person can judge.
  new ActionError("provider_refused", changed || reply.status >= 500, [
    { kind: "result", content: `HTTP ${reply.status}` },
  ]);

async function expect2xx(reply: Promise<Reply>, changed = false) {
  const r = await reply;
  if (r.status < 200 || r.status > 299) throw refused(r, changed);
  return r.json;
}

const repo = (a: Args) =>
  `/repos/${encodeURIComponent(a["owner"]!)}/${encodeURIComponent(a["repo"]!)}`;
const file = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const fromBase64 = (v: string) =>
  new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(atob(v.replace(/\s/g, "")), (c) => c.charCodeAt(0)),
  );
const toBase64 = (v: string) => btoa(String.fromCharCode(...new TextEncoder().encode(v)));

async function readFile(call: Call, a: Args) {
  const at = a["ref"] ? `?ref=${encodeURIComponent(a["ref"])}` : "";
  const found = await expect2xx(call("GET", `${repo(a)}/contents/${file(a["path"]!)}${at}`));
  let text: string;
  try {
    text = fromBase64(String(found["content"] ?? ""));
  } catch {
    throw new ActionError("not_a_text_file", false);
  }
  if (text.length > FILE_LIMIT) throw new ActionError("file_too_large", false);
  return text;
}

async function openPullRequest(call: Call, a: Args) {
  const base = String((await expect2xx(call("GET", repo(a))))["default_branch"]);
  const head = await expect2xx(call("GET", `${repo(a)}/git/ref/heads/${encodeURIComponent(base)}`));
  const sha = (head["object"] as { sha?: string } | undefined)?.sha;
  const wanted = FILE_SLOTS.filter((slot) => a["path" + slot]).map((slot) => ({
    path: a["path" + slot]!,
    content: a["content" + slot]!,
  }));
  // Compared before anything is written, so an unchanged proposal leaves no empty branch.
  const changes: { path: string; content: string; sha?: string }[] = [];
  for (const f of wanted) {
    const url = `${repo(a)}/contents/${file(f.path)}`;
    const current = await call("GET", `${url}?ref=${encodeURIComponent(base)}`);
    if (current.status === 404) changes.push(f);
    else if (current.status !== 200) throw refused(current, false);
    else if (current.json["content"] === undefined) throw new ActionError("not_a_text_file", false);
    else if (String(current.json["content"]).replace(/\s/g, "") !== toBase64(f.content))
      changes.push({ ...f, sha: String(current.json["sha"]) });
  }
  if (!changes.length) throw new ActionError("nothing_to_change", false);
  // The branch name follows from the change, so the same change cannot be proposed twice.
  const hash = new Bun.CryptoHasher("sha256")
    .update(JSON.stringify(wanted.map((f) => [f.path, f.content])))
    .digest("hex");
  const branch = "trinity/" + hash.slice(0, 16);
  await expect2xx(call("POST", `${repo(a)}/git/refs`, { ref: "refs/heads/" + branch, sha }));
  for (const f of changes)
    await expect2xx(
      call("PUT", `${repo(a)}/contents/${file(f.path)}`, {
        message: a["title"],
        content: toBase64(f.content),
        branch,
        ...(f.sha ? { sha: f.sha } : {}),
      }),
      true,
    );
  const pull = await expect2xx(
    call("POST", `${repo(a)}/pulls`, {
      title: a["title"],
      head: branch,
      base,
      body: a["body"] ?? "",
    }),
    true,
  );
  return `Opened pull request ${String(pull["html_url"])} from ${branch}. Not merged.`;
}

async function unreadMail(call: Call) {
  const list = await expect2xx(
    call("GET", "/gmail/v1/users/me/messages?q=is%3Aunread%20newer_than%3A2d&maxResults=10"),
  );
  const lines: string[] = [];
  for (const m of (list["messages"] ?? []) as { id: string }[]) {
    const mail = await expect2xx(
      call(
        "GET",
        `/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
      ),
    );
    const headers = ((mail["payload"] as { headers?: { name: string; value: string }[] })
      ?.headers ?? []) as { name: string; value: string }[];
    const get = (name: string) => headers.find((h) => h.name === name)?.value ?? "";
    lines.push(
      `${get("From")} | ${get("Subject")} | ${String(mail["snippet"] ?? "")}`.slice(0, 300),
    );
  }
  return lines.join("\n") || "No unread email.";
}

async function agenda(call: Call) {
  const from = new Date();
  const query = new URLSearchParams({
    timeMin: from.toISOString(),
    timeMax: new Date(from.getTime() + 86_400_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "20",
  });
  const found = await expect2xx(call("GET", `/calendar/v3/calendars/primary/events?${query}`));
  const events = (found["items"] ?? []) as {
    summary?: string;
    start?: { dateTime?: string; date?: string };
  }[];
  return (
    events
      .map((e) => `${e.start?.dateTime ?? e.start?.date ?? ""} | ${e.summary ?? ""}`)
      .join("\n") || "No events."
  );
}

async function openIssues(call: Call, a: Args) {
  const found = await expect2xx(call("GET", `${repo(a)}/issues?state=open&per_page=15`));
  const issues = found as unknown as { number: number; title: string; pull_request?: unknown }[];
  return (
    issues
      .map((i) => `${i.pull_request ? "PR" : "Issue"} #${i.number} ${i.title}`.slice(0, 150))
      .join("\n") || "Nothing open."
  );
}

export const COMPOSITES: Record<string, (call: Call, args: Args) => Promise<string>> = {
  "github.read_file": readFile,
  "github.open_pull_request": openPullRequest,
  "github.open_issues": openIssues,
  "google.unread_mail": unreadMail,
  "google.agenda": agenda,
};
