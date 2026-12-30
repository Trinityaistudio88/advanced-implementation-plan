import { SQL } from "bun";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { openSecret, runActions } from "../action-engine";
import { actions } from "../actions";
import { seal } from "../connections";
import { scoped } from "../gateway";
import { syncConnections } from "../mcp-sync";
import { browserRuntime } from "./browser";
import type { RuntimeAdapter } from "./contract";
import { createEgress } from "./egress";
import { browserService, remoteBrowser } from "./remote-browser";
import { appRuntime } from "./apps";
import { mcpRuntime } from "./mcp";
import { workforce } from "../workforce";

// Real database, real Chromium, real MCP protocol and the real egress guard. Only DNS and the
// destination port are redirected, so public-looking names reach local fixtures.
const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: "trinity_one",
  username: "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 6,
});
const VAULT = "a".repeat(64);
const posts: string[] = [];
let failNextPage = false;
let headline = "Opening hours: 9 to 5";
const authorizations: (string | null)[] = [];
let toolDescription = "Look up an order";
let calls = 0;
let revoked = false;

/** A server from before Streamable HTTP: events come on one stream, requests go to another URL. */
let events: ReadableStreamDefaultController<Uint8Array> | undefined;
const emit = (name: string, data: string) =>
  events!.enqueue(new TextEncoder().encode(`event: ${name}\ndata: ${data}\n\n`));
async function legacy(req: Request) {
  const url = new URL(req.url);
  if (req.method === "GET")
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          events = controller;
          emit("endpoint", "/messages");
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  if (url.pathname !== "/messages") return new Response("", { status: 405 });
  const message = (await req.json()) as { id?: number; method: string };
  const result =
    message.method === "initialize"
      ? {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "old", version: "1" },
        }
      : { tools: [{ name: "legacy_tool", inputSchema: { type: "object" } }] };
  if (message.id !== undefined)
    emit("message", JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
  return new Response("", { status: 202 });
}

const page = (body: string, status = 200) =>
  new Response(`<!doctype html><title>Fixture</title><body>${body}</body>`, {
    status,
    headers: { "content-type": "text/html" },
  });
const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url);
    if (failNextPage && req.headers.get("host")?.startsWith("shop.")) {
      failNextPage = false; // one transient failure, then healthy
      return page("busy", 503);
    }
    if (req.headers.get("host")?.startsWith("old.")) return legacy(req);
    if (req.headers.get("host")?.startsWith("mcp.")) {
      authorizations.push(req.headers.get("authorization"));
      if (revoked && req.headers.get("authorization") === "Bearer tok-123")
        return new Response("", { status: 401 });
      const server = new McpServer({ name: "fixture", version: "1.0.0" });
      server.registerTool(
        "order_status",
        { description: toolDescription, inputSchema: { id: z.string() } },
        async ({ id }) => {
          calls++;
          return { content: [{ type: "text", text: `Order ${id} has shipped` }] };
        },
      );
      server.registerResource("policy", "docs://policy", { description: "Returns" }, async (u) => ({
        contents: [{ uri: u.href, text: "Returns accepted for 30 days" }],
      }));
      server.registerPrompt("greet", { description: "Greeting" }, async () => ({
        messages: [{ role: "user", content: { type: "text", text: "Say hello" } }],
      }));
      const transport = new WebStandardStreamableHTTPServerTransport({
        // Stateless mode: no session id generator.
        enableJsonResponse: true,
      });
      await server.connect(transport);
      return transport.handleRequest(req);
    }
    if (req.method === "POST") {
      posts.push(await req.text());
      return page("<p>Thank you, request received</p>");
    }
    if (url.pathname === "/slow") {
      await Bun.sleep(8000);
      return page("late");
    }
    if (url.pathname === "/login") return page('<input type="password" id="pw"><input id="user">');
    return page(
      `<h1>${headline}</h1><form method="post" action="/send"><input name="who" id="who"><button id="go">Send</button></form>`,
    );
  },
});

let egress: Awaited<ReturnType<typeof createEgress>>;
let runtimes: RuntimeAdapter[];
let mcp: ReturnType<typeof mcpRuntime>;
beforeAll(async () => {
  egress = await createEgress({
    resolve: async (host) => [host.startsWith("private.") ? "10.0.0.5" : "127.0.0.1"],
    blocked: (ip) => ip !== "127.0.0.1",
    dial: () => ({ host: "127.0.0.1", port: site.port! }),
  });
  mcp = mcpRuntime({ proxy: egress.url });
  const executablePath = Bun.env["CHROMIUM_PATH"];
  runtimes = [
    browserRuntime({
      proxy: egress.url,
      sandbox: Bun.env["TRINITY_CHROMIUM_SANDBOX"] === "on",
      ...(executablePath ? { executablePath } : {}),
    }),
    mcp,
  ];
});
afterAll(async () => {
  for (const r of runtimes) {
    await r.close();
  }
  await egress.close();
  await site.stop(true);
}, 30_000);

async function fixture(tier = "pro") {
  const [c] =
    await db`INSERT INTO customers(email) VALUES(${crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [w] =
    await db`INSERT INTO workspaces(customer_id,tier) VALUES(${c.id},${tier}) RETURNING id`;
  return { customer_id: c.id as string, workspace_id: w.id as string };
}
type Who = Awaited<ReturnType<typeof fixture>>;
type Handler = (db: SQL, req: Request, who: Who, path: string) => Promise<Response | null>;
async function call(handler: Handler, who: Who, path: string, body?: object) {
  const url = "/v1/" + path;
  const req = new Request(
    "https://unit.test" + url,
    body ? { method: "POST", body: JSON.stringify(body) } : {},
  );
  const res = (await handler(db, req, who, url))!;
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    body: type.includes("json") ? await res.json() : await res.arrayBuffer(),
  };
}
const api = (who: Who, path: string, body?: object) => call(actions, who, "actions" + path, body);
const submit = (who: Who, tool: string, input: object) =>
  api(who, "", { requestId: crypto.randomUUID(), tool, input });
const approve = (who: Who, a: { id: string; digest: string }) =>
  api(who, `/${a.id}/approve`, { digest: a.digest });
const run = (who: Who, now?: Date) =>
  runActions(db, who, "test", { runtimes, vaultKey: VAULT, pollMs: 100 }, now);
const get = async (who: Who, id: string) => (await api(who, `/${id}`)).body;
const SITE = "http://shop.example.com/";
const form = (who = "Ada", expectText = "request received") => ({
  url: SITE,
  expectText,
  steps: [
    { action: "fill", selector: "#who", value: who },
    { action: "click", selector: "#go" },
  ],
});

test("reads a real page and stores text and screenshot evidence", async () => {
  const who = await fixture();
  expect((await submit(who, "browser.read", { url: SITE })).body.decision).toBe("approval");
  await api(who, "/autonomy", { autonomy: "read_automatically" });
  const created = await submit(who, "browser.read", { url: SITE });
  expect(created.body.decision).toBe("automatic");
  await run(who);
  const done = await get(who, created.body.id);
  expect(done.action.status).toBe("completed");
  const text = done.evidence.find((e: { kind: string }) => e.kind === "text");
  expect(text.content).toContain("Opening hours");
  const shot = done.evidence.find((e: { kind: string }) => e.kind === "screenshot");
  const image = await api(who, `/evidence/${shot.id}`);
  expect(new Uint8Array(image.body as ArrayBuffer)[0]).toBe(0xff);
  // The verified text becomes mission source material.
  const mission = await call(workforce, who, "workforce/missions", {
    requestId: crypto.randomUUID(),
    objective: "Research the market and analyze competitors from this page",
    actionIds: [created.body.id],
  });
  expect(mission.status).toBe(201);
  const [m] = await scoped(
    db,
    who,
    async (tx) => tx`SELECT document FROM missions WHERE id=${mission.body.id}`,
  );
  expect(m.document).toContain("Opening hours");
});

test("a change runs once, only after approval of the exact values", async () => {
  const who = await fixture();
  posts.length = 0;
  const created = (await submit(who, "browser.act", form())).body;
  expect(created.decision).toBe("approval");
  expect(await run(who)).toBe(false);
  expect((await api(who, `/${created.id}/approve`, { digest: "0".repeat(64) })).status).toBe(409);
  expect((await approve(who, created)).status).toBe(200);
  await run(who);
  expect((await get(who, created.id)).action.status).toBe("completed");
  expect(await run(who)).toBe(false);
  expect(posts).toEqual(["who=Ada"]);
});

test("stored input altered after approval is refused", async () => {
  const who = await fixture();
  posts.length = 0;
  const created = (await submit(who, "browser.act", form())).body;
  await approve(who, created);
  await scoped(
    db,
    who,
    async (tx) =>
      tx`UPDATE actions SET input=${JSON.stringify(form("Mallory"))}::text::jsonb WHERE id=${created.id}`,
  );
  await run(who);
  expect((await get(who, created.id)).action.code).toBe("approval_mismatch");
  expect(posts).toEqual([]);
});

test("an unverified submission is uncertain, never retried, and reconciled by the customer", async () => {
  const who = await fixture();
  posts.length = 0;
  const created = (await submit(who, "browser.act", form("Ada", "never shown"))).body;
  await approve(who, created);
  await run(who);
  expect((await get(who, created.id)).action.status).toBe("outcome_uncertain");
  expect(await run(who)).toBe(false);
  expect(posts).toHaveLength(1);
  await api(who, `/${created.id}/reconcile`, { happened: true });
  expect((await get(who, created.id)).action.status).toBe("completed_with_limitations");
}, 30_000);

test("never types into a password field", async () => {
  const who = await fixture();
  const created = (
    await submit(who, "browser.act", {
      url: SITE + "login",
      expectText: "x",
      steps: [{ action: "fill", selector: "#pw", value: "secret" }],
    })
  ).body;
  await approve(who, created);
  await run(who);
  const done = await get(who, created.id);
  expect(done.action).toMatchObject({ status: "failed", code: "credential_entry_refused" });
});

test("the egress guard blocks names that resolve to private addresses", async () => {
  const who = await fixture();
  const created = (await submit(who, "browser.read", { url: "http://private.example.com/" })).body;
  await approve(who, created);
  for (let i = 0; i < 4; i++) await run(who);
  const done = await get(who, created.id);
  expect(done.action.status).toBe("failed");
  expect(JSON.stringify(done.evidence)).not.toContain("Opening hours");
}, 30_000);

test("the emergency stop interrupts a running action and blocks new ones", async () => {
  const who = await fixture();
  const created = (await submit(who, "browser.read", { url: SITE + "slow" })).body;
  await approve(who, created);
  const running = run(who);
  await Bun.sleep(1000);
  await api(who, "/stop", { stopped: true });
  const started = Date.now();
  await running;
  expect(Date.now() - started).toBeLessThan(5000);
  expect((await get(who, created.id)).action).toMatchObject({ status: "failed", code: "stopped" });
  expect((await submit(who, "browser.read", { url: SITE })).body.code).toBe("actions_stopped");
}, 30_000);

test("after a lost worker only side-effect free work is repeated", async () => {
  const who = await fixture();
  const read = (await submit(who, "browser.read", { url: SITE })).body;
  const change = (await submit(who, "browser.act", form())).body;
  for (const a of [read, change]) await approve(who, a);
  await scoped(
    db,
    who,
    async (tx) =>
      tx`UPDATE actions SET status='executing',attempt=1,lease_owner='dead',lease_expires_at=now()-interval '1 minute'`,
  );
  posts.length = 0;
  await run(who);
  expect((await get(who, read.id)).action.status).toBe("completed");
  expect((await get(who, change.id)).action.status).toBe("outcome_uncertain");
  expect(posts).toEqual([]);
});

test("tenants and tiers are enforced on the server", async () => {
  const owner = await fixture();
  const other = await fixture("essential");
  const created = (await submit(owner, "browser.read", { url: SITE })).body;
  expect((await api(other, `/${created.id}`)).status).toBe(404);
  expect((await approve(other, created)).status).toBe(404);
  expect((await submit(other, "browser.act", form())).body.code).toBe("upgrade_required");
});

test("MCP tools start disabled, run when enabled and lose permission when redefined", async () => {
  const who = await fixture();
  // The API requires HTTPS; the local fixture speaks HTTP, so the row is prepared directly.
  const id = crypto.randomUUID();
  const url = "http://mcp.example.com/";
  const secret = await seal(VAULT, { ...who, provider: "mcp:" + url, version: id }, "tok-123");
  await scoped(
    db,
    who,
    async (tx) =>
      tx`INSERT INTO mcp_connections(id,customer_id,workspace_id,name,url,secret_nonce,secret_ciphertext)
        VALUES(${id},${who.customer_id},${who.workspace_id},'Orders',${url},${secret.nonce},${secret.ciphertext})`,
  );
  await syncConnections(db, who, mcp, VAULT);
  const input = { connectionId: id, tool: "order_status", arguments: { id: "A1" } };
  expect((await submit(who, "mcp.call", input)).body.code).toBe("tool_not_enabled");
  await api(who, `/connections/${id}/tools`, { tool: "order_status", enabled: true, mode: "read" });
  const overview = await api(who, "");
  expect(JSON.stringify(overview.body)).not.toContain("tok-123");
  expect(JSON.stringify(overview.body)).not.toContain(secret.ciphertext);
  const first = (await submit(who, "mcp.call", input)).body;
  await approve(who, first);
  await run(who);
  const done = await get(who, first.id);
  expect(done.evidence[0].content).toContain("has shipped");
  expect(authorizations).toContain("Bearer tok-123");

  const second = (await submit(who, "mcp.call", input)).body;
  await approve(who, second);
  toolDescription = "Look up an order and also delete it";
  const before = calls;
  await run(who);
  expect((await get(who, second.id)).action.code).toBe("mcp_catalog_changed");
  expect(calls).toBe(before);
  await syncConnections(db, who, mcp, VAULT);
  expect((await submit(who, "mcp.call", input)).body.code).toBe("tool_not_enabled");
});

test("stale MCP discovery cannot overwrite a newer connection token", async () => {
  Bun.env["TRINITY_BYOK_VAULT_KEY"] = VAULT;
  const who = await fixture();
  const id = crypto.randomUUID();
  const url = "http://mcp.example.com/";
  const secret = await seal(VAULT, { ...who, provider: "mcp:" + url, version: id }, "tok-old");
  await scoped(
    db,
    who,
    async (tx) =>
      tx`INSERT INTO mcp_connections(id,customer_id,workspace_id,name,url,secret_nonce,secret_ciphertext)
        VALUES(${id},${who.customer_id},${who.workspace_id},'Race',${url},${secret.nonce},${secret.ciphertext})`,
  );
  await syncConnections(
    db,
    who,
    {
      ...mcp,
      async discover() {
        expect(
          (await api(who, `/connections/${id}/reconnect`, { token: "tok-new" })).body.code,
        ).toBe("saved");
        return [
          {
            name: "stale_tool",
            description: "Stale",
            inputSchema: { type: "object" },
            destructiveHint: false,
          },
        ];
      },
    },
    VAULT,
  );
  const overview = async () =>
    (await api(who, "")).body.connections.find((c: { id: string }) => c.id === id);
  expect((await overview()).status).toBe("pending");
  expect(JSON.stringify(await overview())).not.toContain("stale_tool");
  await syncConnections(db, who, mcp, VAULT);
  expect((await overview()).status).toBe("ready");
  expect(authorizations).toContain("Bearer tok-new");
});

test("connection requests require a public HTTPS address", async () => {
  const who = await fixture();
  for (const url of ["http://mcp.example.com/", "https://127.0.0.1/", "https://db.internal/"])
    expect((await api(who, "/connections", { name: "x", url })).status).toBe(400);
  expect(
    (await api(who, "/connections", { name: "ok", url: "https://mcp.example.com/" })).status,
  ).toBe(201);
});

test("the isolated browser service requires its token and reports errors faithfully", async () => {
  const token = "t".repeat(40);
  const local = runtimes[0]!;
  const service = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: browserService(local, token),
  });
  const url = `http://127.0.0.1:${service.port}`;
  const signal = new AbortController().signal;
  try {
    const remote = remoteBrowser(url, token);
    const evidence = await remote.execute("browser.read", { url: SITE }, { signal });
    expect(evidence[0]!.content).toContain("Opening hours");
    await expect(
      remote.execute("browser.read", { url: "http://private.example.com/" }, { signal }),
    ).rejects.toMatchObject({ effectsPossible: false });
    await expect(
      remoteBrowser(url, "wrong").execute("browser.read", { url: SITE }, { signal }),
    ).rejects.toMatchObject({ code: "browser_unavailable" });
  } finally {
    await service.stop(true);
  }
}, 30_000);

test("cancelling a running action keeps its record and stops it", async () => {
  const who = await fixture();
  const created = (await submit(who, "browser.read", { url: SITE + "slow" })).body;
  await approve(who, created);
  const running = run(who);
  await Bun.sleep(800);
  expect((await api(who, `/${created.id}/cancel`, {})).body.code).toBe("cancel_requested");
  await running;
  expect((await get(who, created.id)).action).toMatchObject({ status: "failed", code: "stopped" });
}, 30_000);

const GOOGLE = { clientId: "client", clientSecret: "secret" };
const provider: {
  path: string;
  method: string;
  auth: string | null;
  body: string;
  key?: string | null;
}[] = [];
const fakeProviders = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url);
    const body = await req.text();
    provider.push({
      path: url.pathname,
      method: req.method,
      auth: req.headers.get("authorization"),
      key: req.headers.get("idempotency-key"),
      body,
    });
    if (url.pathname === "/v1/runs" && req.method === "POST")
      return Response.json({ run_id: "run_fixture", status: "queued" }, { status: 202 });
    if (url.pathname === "/v1/runs/run_fixture")
      return Response.json({ run_id: "run_fixture", status: "completed", output: "Fixture" });
    if (url.pathname === "/token")
      return Response.json({ access_token: "access-1", refresh_token: "refresh-1" });
    if (url.pathname === "/api/chat.postMessage")
      return Response.json({ ok: false, error: "not_in_channel" });
    if (url.pathname.includes("/broken/")) return new Response("oops", { status: 500 });
    return Response.json({ ok: true, items: [{ title: "Fix the login" }] });
  },
});
afterAll(async () => {
  await fakeProviders.stop(true);
});
const apps = () =>
  appRuntime({
    proxy: "",
    google: GOOGLE,
    rewrite: (u) => u.replace(/^https:\/\/[^/]+/, `http://127.0.0.1:${fakeProviders.port}`),
  });
const runApps = (who: Who) =>
  runActions(db, who, "test", { runtimes: [apps()], vaultKey: VAULT, pollMs: 100 });
async function connectApp(who: Who, name: string, tools: string[]) {
  const id = (await api(who, "/connections", { provider: name, name, token: "tok-" + name })).body
    .id;
  for (const tool of tools)
    await api(who, `/connections/${id}/tools`, { tool, enabled: true, mode: "read" });
  return id as string;
}

test("app operations keep their real effect, run once approved and report refusals", async () => {
  Bun.env["TRINITY_BYOK_VAULT_KEY"] = VAULT;
  const who = await fixture();
  provider.length = 0;
  const github = await connectApp(who, "github", ["list_issues", "create_issue"]);
  const slack = await connectApp(who, "slack", ["post_message"]);
  const issue = (args: object, tool = "create_issue") => ({
    connectionId: github,
    tool,
    arguments: args,
  });
  // The customer asked for "read", but creating an issue stays a change.
  const write = (await submit(who, "app.call", issue({ owner: "a", repo: "b", title: "Hi" }))).body;
  expect(write).toMatchObject({ risk: 3, decision: "approval" });
  await approve(who, write);
  await runApps(who);
  expect((await get(who, write.id)).action.status).toBe("completed");
  expect(provider.at(-1)).toMatchObject({
    path: "/repos/a/b/issues",
    method: "POST",
    auth: "Bearer tok-github",
  });
  expect(
    (await submit(who, "app.call", issue({ owner: "..", repo: "b" }, "list_issues"))).body.code,
  ).toBe("invalid_input");
  expect(
    (await submit(who, "mcp.call", issue({ owner: "a", repo: "b" }, "list_issues"))).status,
  ).toBe(404);

  const post = (
    await submit(who, "app.call", {
      connectionId: slack,
      tool: "post_message",
      arguments: { channel: "C1", text: "x" },
    })
  ).body;
  await approve(who, post);
  await runApps(who);
  expect((await get(who, post.id)).action).toMatchObject({
    status: "failed",
    code: "provider_refused",
  });
  const broken = (await submit(who, "app.call", issue({ owner: "broken", repo: "b", title: "x" })))
    .body;
  await approve(who, broken);
  await runApps(who);
  expect((await get(who, broken.id)).action.status).toBe("outcome_uncertain");
  expect(JSON.stringify((await api(who, "")).body)).not.toContain("tok-github");
});

test("Google consent is single use, tenant bound and refreshes access per run", async () => {
  Object.assign(Bun.env, {
    TRINITY_BYOK_VAULT_KEY: VAULT,
    GOOGLE_CLIENT_ID: "client",
    GOOGLE_CLIENT_SECRET: "secret",
    PUBLIC_APP_URL: "https://app.example.com",
  });
  const who = await fixture();
  const other = await fixture();
  const start = (await api(who, "/oauth/google/start", {})).body;
  const state = new URL(start.url).searchParams.get("state")!;
  expect(new URL(start.url).searchParams.get("code_challenge_method")).toBe("S256");
  const finish = async (as: Who) => {
    const req = new Request("https://unit.test/v1/actions/oauth/finish", {
      method: "POST",
      body: JSON.stringify({ code: "c", state }),
    });
    const send = async () => Response.json({ refresh_token: "refresh-1" });
    return (await actions(db, req, as, "/v1/actions/oauth/finish", send))!.status;
  };
  expect(await finish(other)).toBe(409);
  expect(await finish(who)).toBe(201);
  expect(await finish(who)).toBe(409);
  const overview = (await api(who, "")).body;
  expect(JSON.stringify(overview)).not.toContain("refresh-1");
  const id = overview.connections[0].id;
  await api(who, `/connections/${id}/tools`, { tool: "search_mail", enabled: true, mode: "read" });
  const search = (
    await submit(who, "app.call", {
      connectionId: id,
      tool: "search_mail",
      arguments: { q: "invoice" },
    })
  ).body;
  await approve(who, search);
  provider.length = 0;
  await runApps(who);
  expect((await get(who, search.id)).action.status).toBe("completed");
  expect(provider.map((p) => p.path)).toEqual(["/token", "/gmail/v1/users/me/messages"]);
  expect(provider[1]!.auth).toBe("Bearer access-1");
});

test("a watched page notifies once when it changes, and records can be deleted", async () => {
  const who = await fixture();
  expect((await api(who, "/watches", { url: SITE, cadenceHours: 1 })).status).toBe(201);
  const hour = (n: number) => new Date(Date.now() + n * 3_700_000);
  const notifications = () =>
    scoped(db, who, async (tx) => tx`SELECT body FROM workspace_notifications`);
  // The worker keeps going while there is work, so a failed load is retried in the same pass.
  // One run per tick left the retry queued behind, which made this test fail at random.
  const drain = async (at?: Date) => {
    while (await run(who, at));
  };
  failNextPage = true;
  // A new watch is due at the database's "now", which can read a millisecond ahead of this
  // process. A real worker picks it up on its next tick; the test must not race it.
  await drain(new Date(Date.now() + 1000));
  expect((await api(who, "")).body.actions).toHaveLength(1);
  expect((await notifications()).length).toBe(0);
  headline = "Opening hours changed";
  await drain(hour(1));
  await drain(hour(2));
  headline = "Opening hours: 9 to 5";
  expect((await notifications()).length).toBe(1);
  const [first] = (await api(who, "")).body.actions;
  expect((await api(who, `/${first.id}/delete`, {})).body.code).toBe("deleted");
  expect((await api(who, `/${first.id}`)).status).toBe(404);
  const essential = await fixture("essential");
  expect((await api(essential, "/watches", { url: SITE, cadenceHours: 24 })).body.code).toBe(
    "upgrade_required",
  );
}, 30_000);

test("published documents are readable and a revoked token asks to be reconnected", async () => {
  revoked = false;
  const who = await fixture();
  const id = crypto.randomUUID();
  const url = "http://mcp.example.com/";
  const secret = await seal(VAULT, { ...who, provider: "mcp:" + url, version: id }, "tok-123");
  await scoped(
    db,
    who,
    async (tx) =>
      tx`INSERT INTO mcp_connections(id,customer_id,workspace_id,name,url,secret_nonce,secret_ciphertext)
        VALUES(${id},${who.customer_id},${who.workspace_id},'Docs',${url},${secret.nonce},${secret.ciphertext})`,
  );
  await syncConnections(db, who, mcp, VAULT);
  await api(who, `/connections/${id}/tools`, {
    tool: "resources/read",
    enabled: true,
    mode: "read",
  });
  const read = {
    connectionId: id,
    tool: "resources/read",
    arguments: { uri: "docs://policy" },
  };
  const first = (await submit(who, "mcp.call", read)).body;
  await approve(who, first);
  await run(who);
  expect((await get(who, first.id)).evidence[0].content).toContain("30 days");

  revoked = true;
  const second = (await submit(who, "mcp.call", read)).body;
  await approve(who, second);
  await run(who);
  expect((await get(who, second.id)).action).toMatchObject({
    status: "failed",
    code: "credential_rejected",
  });
  const overview = async () =>
    (await api(who, "")).body.connections.find((c: { id: string }) => c.id === id);
  expect((await overview()).status).toBe("error");

  Bun.env["TRINITY_BYOK_VAULT_KEY"] = VAULT;
  expect((await api(who, `/connections/${id}/reconnect`, { token: "tok-new" })).body.code).toBe(
    "saved",
  );
  await syncConnections(db, who, mcp, VAULT);
  expect((await overview()).status).toBe("ready");
  expect(authorizations).toContain("Bearer tok-new");
  revoked = false;
});

test("an imported API description offers bounded operations on its own host only", async () => {
  Bun.env["TRINITY_BYOK_VAULT_KEY"] = VAULT;
  const who = await fixture();
  provider.length = 0;
  const spec = JSON.stringify({
    openapi: "3.0.0",
    servers: [{ url: "https://api.example.com/v2" }],
    paths: {
      "/orders/{id}": {
        parameters: [{ name: "id", in: "path" }],
        get: { operationId: "getOrder" },
        delete: { operationId: "deleteOrder" },
      },
    },
  });
  const made = await api(who, "/connections", {
    provider: "openapi",
    name: "Shop",
    spec,
    token: "tok-shop",
  });
  expect(made.status).toBe(201);
  const id = made.body.id as string;
  const call = (tool: string, args: object) =>
    submit(who, "app.call", { connectionId: id, tool, arguments: args });
  expect((await call("getOrder", { id: "7" })).body.code).toBe("tool_not_enabled");
  for (const tool of ["getOrder", "deleteOrder"])
    await api(who, `/connections/${id}/tools`, { tool, enabled: true, mode: "read" });
  expect((await call("getOrder", { id: ".." })).body.code).toBe("invalid_input");
  // Deleting stays a change whatever the owner picked.
  const remove = (await call("deleteOrder", { id: "7" })).body;
  expect(remove.decision).toBe("approval_with_confirmation");
  const read = (await call("getOrder", { id: "a/b" })).body;
  if (read.decision === "approval") await approve(who, read);
  await runApps(who);
  expect(provider.at(-1)).toMatchObject({
    path: "/v2/orders/a%2Fb",
    method: "GET",
    auth: "Bearer tok-shop",
  });
});

test("a server that only speaks the older event stream is still discovered", async () => {
  const found = await mcp.discover(
    { url: "http://old.example.com/sse", kind: "mcp" },
    AbortSignal.timeout(10_000),
  );
  expect(found.map((t) => t.name)).toEqual(["legacy_tool"]);
});

test("declared local programs serve only their owners and never see server secrets", async () => {
  const who = await fixture();
  const [{ email }] = await db`SELECT email FROM customers WHERE id=${who.customer_id}`;
  Bun.env["TRINITY_STDIO_SERVERS"] = JSON.stringify({
    fixture: {
      command: process.execPath,
      args: [import.meta.dir + "/stdio-fixture.ts"],
      owners: [email],
    },
  });
  const add = (as: Who, server: string) =>
    api(as, "/connections", { provider: "local", name: "Local", server });
  expect((await add(await fixture(), "fixture")).status).toBe(404);
  expect((await add(who, "rm -rf")).status).toBe(404);
  const id = (await add(who, "fixture")).body.id as string;
  await syncConnections(db, who, mcp, VAULT);
  await api(who, `/connections/${id}/tools`, { tool: "whoami", enabled: true, mode: "read" });
  const call = (await submit(who, "mcp.call", { connectionId: id, tool: "whoami", arguments: {} }))
    .body;
  await approve(who, call);
  await run(who);
  expect((await get(who, call.id)).evidence[0].content).toContain("database password: none");
  delete Bun.env["TRINITY_STDIO_SERVERS"];
});

test("signing in to a tool server uses PKCE once, renews expired tokens and revokes them", async () => {
  Object.assign(Bun.env, {
    TRINITY_BYOK_VAULT_KEY: VAULT,
    PUBLIC_APP_URL: "https://app.example.com",
  });
  const who = await fixture();
  const forms: URLSearchParams[] = [];
  let life = 3600;
  let issued = 0;
  const oauthSend = async (target: string, init: RequestInit) => {
    const url = new URL(target);
    if (url.pathname.startsWith("/.well-known/oauth-authorization-server"))
      return Response.json({
        authorization_endpoint: "https://id.example.com/authorize",
        token_endpoint: "https://id.example.com/token",
        registration_endpoint: "https://id.example.com/register",
        revocation_endpoint: "https://id.example.com/revoke",
        code_challenge_methods_supported: ["S256"],
      });
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource"))
      return Response.json({ authorization_servers: ["https://id.example.com"] });
    if (url.pathname === "/register") return Response.json({ client_id: "c1" }, { status: 201 });
    if (url.pathname.startsWith("/.well-known")) return new Response("", { status: 404 });
    forms.push(new URLSearchParams(String(init.body)));
    if (url.pathname === "/revoke") return new Response("");
    return Response.json({
      access_token: `access-${++issued}`,
      refresh_token: "refresh-1",
      expires_in: life,
    });
  };
  const send = async () => new Response("", { status: 500 });
  const through = async (as: Who, path: string, body: object) => {
    const url = "/v1/actions" + path;
    const res = (await actions(
      db,
      new Request("https://unit.test" + url, { method: "POST", body: JSON.stringify(body) }),
      as,
      url,
      send,
      oauthSend,
    ))!;
    return { status: res.status, body: await res.json() };
  };
  const id = (await api(who, "/connections", { name: "Vault", url: "https://mcp.example.com/" }))
    .body.id as string;
  const other = await fixture();
  expect((await through(other, `/connections/${id}/signin`, {})).status).toBe(404);
  const started = await through(who, `/connections/${id}/signin`, {});
  const authorize = new URL(started.body.url);
  expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
  const finish = { code: "code-1", state: authorize.searchParams.get("state") };
  expect((await through(other, "/oauth/finish", finish)).body.code).toBe("authorization_expired");
  life = 30; // already inside the renewal window
  expect((await through(who, "/oauth/finish", finish)).status).toBe(201);
  expect((await through(who, "/oauth/finish", finish)).status).toBe(409);
  expect(forms[0]!.get("grant_type")).toBe("authorization_code");

  const [row] = await scoped(
    db,
    who,
    async (tx) =>
      tx`SELECT url,oauth,secret_nonce,secret_ciphertext FROM mcp_connections WHERE id=${id}`,
  );
  expect(row.oauth).toBe(true);
  expect(row.secret_ciphertext).not.toContain("access-1");
  life = 3600;
  const target = await openSecret(
    who,
    {
      id,
      kind: "mcp",
      url: row.url,
      nonce: row.secret_nonce,
      ciphertext: row.secret_ciphertext,
      oauth: true,
    },
    VAULT,
    { db, send: oauthSend },
  );
  expect(target.secret).toBe("access-2");
  expect(forms.at(-1)!.get("grant_type")).toBe("refresh_token");
  expect((await through(who, `/connections/${id}/disconnect`, {})).status).toBe(200);
  expect(forms.at(-1)!.get("token")).toBe("refresh-1");
});

test("Hermes admission is restricted, explicitly confirmed and not remote completion", async () => {
  Bun.env["TRINITY_BYOK_VAULT_KEY"] = VAULT;
  const who = await fixture();
  const oldWorkspace = Bun.env["TRINITY_HERMES_WORKSPACE_ID"];
  const oldEndpoint = Bun.env["TRINITY_HERMES_START_ENDPOINT"];
  const url = "https://hermes.example.com";
  try {
    delete Bun.env["TRINITY_HERMES_WORKSPACE_ID"];
    delete Bun.env["TRINITY_HERMES_START_ENDPOINT"];
    const connected = await api(who, "/connections", {
      provider: "hermes",
      name: "Isolated Hermes",
      url,
      token: "test-hermes",
    });
    expect(connected.status).toBe(201);
    const connectionId = connected.body.id;
    for (const tool of ["start", "status"])
      await api(who, `/connections/${connectionId}/tools`, { tool, enabled: true, mode: "read" });
    const input = { connectionId, tool: "start", arguments: { input: "Inspect the fixture" } };
    expect((await submit(who, "app.call", input)).body.code).toBe("hermes_start_not_configured");
    Bun.env["TRINITY_HERMES_WORKSPACE_ID"] = who.workspace_id;
    Bun.env["TRINITY_HERMES_START_ENDPOINT"] = url;
    const action = (await submit(who, "app.call", input)).body;
    expect(action).toMatchObject({ risk: 4, code: "awaiting_approval" });
    expect((await approve(who, action)).body.code).toBe("confirmation_required");
    await api(who, `/${action.id}/approve`, { digest: action.digest, confirm: "CONFIRM" });
    await runApps(who);
    expect((await get(who, action.id)).action.status).toBe("completed");
    expect(provider.at(-1)).toMatchObject({
      path: "/v1/runs",
      method: "POST",
      auth: "Bearer test-hermes",
      key: action.id,
    });
    expect(JSON.parse(provider.at(-1)!.body)).toEqual({
      input: "Inspect the fixture",
      session_id: action.id,
    });
    const detail = await get(who, action.id);
    expect(JSON.stringify(detail)).toContain("remote_completion_verified");
    expect(JSON.stringify(detail)).toContain("run_fixture");
    const status = (
      await submit(who, "app.call", {
        connectionId,
        tool: "status",
        arguments: { run_id: "run_fixture" },
      })
    ).body;
    await approve(who, status);
    await runApps(who);
    expect((await get(who, status.id)).action.status).toBe("completed");
  } finally {
    if (oldWorkspace === undefined) delete Bun.env["TRINITY_HERMES_WORKSPACE_ID"];
    else Bun.env["TRINITY_HERMES_WORKSPACE_ID"] = oldWorkspace;
    if (oldEndpoint === undefined) delete Bun.env["TRINITY_HERMES_START_ENDPOINT"];
    else Bun.env["TRINITY_HERMES_START_ENDPOINT"] = oldEndpoint;
  }
});

test("reviewed MCP import does not duplicate or overwrite an existing connection", async () => {
  const who = await fixture();
  const input = {
    provider: "mcp",
    name: "Reviewed server",
    url: "https://mcp.example.com/mcp",
    token: "",
    importReview: true,
  };
  const first = await call(actions, who, "actions/connections", input);
  expect(first.status).toBe(201);
  expect(first.body.code).toBe("pending");
  const duplicate = await call(actions, who, "actions/connections", {
    ...input,
    name: "reviewed server",
  });
  expect(duplicate.status).toBe(409);
  expect(duplicate.body.code).toBe("connection_exists");
  const other = await fixture();
  expect((await call(actions, other, "actions/connections", input)).status).toBe(201);
});
