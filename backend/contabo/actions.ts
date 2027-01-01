import { HERMES, buildHermesRequest, hermesOrigin } from "../../src/domain/actions/hermes";
import { canStartHermes } from "./hermes";
import {
  finishSignIn,
  guardedSend,
  revokeTokens,
  startSignIn,
  type Attempt,
  type OAuthSend,
} from "./mcp-oauth";
import { localServersFor, localUrl } from "./local-servers";
import {
  buildApiRequest,
  importOpenApi,
  type ApiOperation,
} from "../../src/domain/actions/openapi";
import type { SQL } from "bun";
import { allowChild, allowInvocation } from "./studio-policy";
import {
  buildRequest,
  CONNECTORS,
  isProvider,
  type Connector,
  type Provider,
} from "../../src/domain/actions/connectors";
import { publicUrl } from "../../src/domain/actions/network";
import {
  actionLimits,
  decide,
  mcpRisk,
  parseInput,
  TOOLS,
  usesConnection,
  type ActionInput,
  type Autonomy,
  type Risk,
  type ToolId,
} from "../../src/domain/actions/registry";
import { hasFeature } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import { digestOf, mcpTool, move, note, sha256, toolHash, type StoredTool } from "./action-engine";
import { authorizationUrl, exchangeCode, googleApp, randomSecret } from "./google-oauth";
import { authorized, grant, listAuthorizations, revoke } from "./authorizations";
import { seal, unseal, vaultConfig } from "./connections";
import { scoped } from "./gateway";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    {
      status,
      headers: {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    },
  );
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const uuid = (v: unknown): v is string =>
  typeof v === "string" && new RegExp(`^${UUID}$`, "i").test(v);
const fromJson = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
type Input = Record<string, unknown>;
type Send = (url: string, init: RequestInit) => Promise<Response>;

async function control(tx: SQL, who: OperationIdentity) {
  await tx`INSERT INTO action_controls(workspace_id,customer_id) VALUES(${who.workspace_id},${who.customer_id})
    ON CONFLICT(workspace_id) DO NOTHING`;
  const [row] =
    await tx`SELECT stopped,autonomy FROM action_controls WHERE workspace_id=${who.workspace_id} FOR UPDATE`;
  return row as { stopped: boolean; autonomy: Autonomy };
}

async function request(tx: SQL, who: OperationIdentity, tier: Tier, body: Input) {
  const { requestId, tool } = body;
  if (!uuid(requestId) || typeof tool !== "string" || !Object.hasOwn(TOOLS, tool))
    return json("invalid_action", 400);
  const id = tool as ToolId;
  const input = parseInput(id, body["input"]);
  if (!input) return json("invalid_input", 400);
  if (!(await allowInvocation(tx, requestId, "action"))) return json("workflow_stopped", 409);
  const [existing] = await tx`SELECT id FROM actions WHERE request_id=${requestId}`;
  if (existing) return json("duplicate_request", 409, { id: existing.id });
  const [recent] =
    await tx`SELECT count(*)::int AS n FROM actions WHERE created_at>now()-interval '1 hour'`;
  if (recent.n >= 60) return json("rate_limited", 429);
  const { stopped, autonomy } = await control(tx, who);
  if (stopped) return json("actions_stopped", 409);
  let risk: Risk = TOOLS[id].risk;
  let definition = "";
  if (usesConnection(id)) {
    const call = input as {
      connectionId: string;
      tool: string;
      arguments: Record<string, unknown>;
    };
    const found = uuid(call.connectionId) ? await mcpTool(tx, call.connectionId, call.tool) : null;
    const kind: string = found?.connection.kind ?? "";
    if (!found || (id === "mcp.call") !== (kind === "mcp")) return json("tool_unavailable", 404);
    // Invalid arguments are refused now, so nothing unusable is ever shown for approval.
    const unusable =
      kind === "openapi"
        ? !buildApiRequest(
            found.connection.url,
            found.tool.inputSchema as ApiOperation,
            call.arguments,
          )
        : kind === "hermes"
          ? !buildHermesRequest(found.connection.url, call.tool, call.arguments)
          : isProvider(kind) && !buildRequest(kind, call.tool, call.arguments);
    if (unusable) return json("invalid_input", 400);
    if (
      kind === "hermes" &&
      call.tool === "start" &&
      !canStartHermes(who.workspace_id, found.connection.url)
    )
      return json("hermes_start_not_configured", 409);
    risk = mcpRisk(found.tool);
    definition = found.tool.hash;
  }
  const decision = decide(risk, autonomy);
  if (decision === "denied") return json("tool_not_enabled", 403);
  if (!hasFeature(tier, risk > 1 ? "actions.write" : "actions.read"))
    return json("upgrade_required", 403);
  const digest = digestOf(id, input, definition);
  const standing =
    decision === "approval" &&
    (await authorized(tx, { tool: id, input, digest, risk }, definition, requestId));
  const approved = decision === "automatic" || standing;
  const status = approved ? "queued" : "awaiting_approval";
  const [row] =
    await tx`INSERT INTO actions(customer_id,workspace_id,request_id,tool,input,risk,digest,status,approved_at)
    VALUES(${who.customer_id},${who.workspace_id},${requestId},${id},${JSON.stringify(input)}::text::jsonb,${risk},${digest},${status},
    ${approved ? new Date().toISOString() : null}) RETURNING id`;
  const how = standing ? "standing_authorization" : decision;
  await note(tx, who, row.id, "requested", { decision: how, risk });
  return json(status, 201, { id: row.id, digest, risk, decision: how });
}

async function command(tx: SQL, who: OperationIdentity, id: string, verb: string, body: Input) {
  const [a] = await tx`SELECT status,digest,risk,request_id FROM actions WHERE id=${id} FOR UPDATE`;
  if (!a) return json("not_found", 404);
  if (verb === "approve") {
    if (!(await allowChild(tx, a.request_id))) return json("workflow_stopped", 409);
    if (a.status !== "awaiting_approval") return json("illegal_state", 409);
    if ((await control(tx, who)).stopped) return json("actions_stopped", 409);
    // The customer approves the exact values they were shown, not merely an identifier.
    if (body["digest"] !== a.digest) return json("approval_mismatch", 409);
    if (a.risk >= 4 && body["confirm"] !== "CONFIRM") return json("confirmation_required", 409);
    await tx`UPDATE actions SET approved_at=now() WHERE id=${id}`;
    await move(tx, who, id, "queued");
    return json("queued");
  }
  if (verb === "authorize") {
    if (a.status !== "awaiting_approval" && a.status !== "completed")
      return json("illegal_state", 409);
    if (body["digest"] !== a.digest) return json("approval_mismatch", 409);
    const [shown] = await tx`SELECT tool,input FROM actions WHERE id=${id}`;
    const input = fromJson<ActionInput>(shown.input);
    let definition = "";
    if (usesConnection(shown.tool as ToolId)) {
      const call = input as { connectionId: string; tool: string };
      const found = await mcpTool(tx, call.connectionId, call.tool);
      if (!found) return json("tool_unavailable", 404);
      definition = found.tool.hash;
      // The connected tool changed since this action was shown.
      if (digestOf(shown.tool as ToolId, input, definition) !== a.digest)
        return json("approval_mismatch", 409);
    }
    const result = await grant(
      tx,
      who,
      { tool: shown.tool, input, digest: a.digest, risk: a.risk },
      definition,
      body["uses"],
      body["days"],
    );
    return json(result.code, result.status, result.id ? { id: result.id } : {});
  }
  if (verb === "cancel") {
    // A running action is only signalled; its worker records the evidence and what is known.
    if (a.status === "executing") {
      await note(tx, who, id, "cancel_requested");
      return json("cancel_requested");
    }
    return (await move(tx, who, id, "cancelled")) ? json("cancelled") : json("illegal_state", 409);
  }
  if (verb === "delete") {
    if (["awaiting_approval", "queued", "executing", "outcome_uncertain"].includes(a.status))
      return json("illegal_state", 409);
    await tx`DELETE FROM actions WHERE id=${id}`;
    return json("deleted");
  }
  if (verb === "reconcile") {
    const { happened } = body;
    if (a.status !== "outcome_uncertain" || typeof happened !== "boolean")
      return json("illegal_state", 409);
    await move(
      tx,
      who,
      id,
      happened ? "completed_with_limitations" : "failed",
      happened ? "customer_confirmed" : "customer_reported_not_done",
    );
    return json("reconciled");
  }
  return json("not_found", 404);
}

async function setStop(tx: SQL, who: OperationIdentity, stopped: boolean) {
  await control(tx, who);
  await tx`UPDATE action_controls SET stopped=${stopped} WHERE workspace_id=${who.workspace_id}`;
  if (stopped) {
    await revoke(tx, null);
    const open = await tx`SELECT id FROM actions WHERE status IN ('queued','awaiting_approval')`;
    for (const a of open) await move(tx, who, a.id, "cancelled", "emergency_stop");
  }
  return json("ok", 200, { stopped });
}

/** Catalogue entries become the same permission records that MCP tools use. */
function catalogueTools(provider: Provider, before: StoredTool[] = []): StoredTool[] {
  const connector: Connector = CONNECTORS[provider];
  return Object.entries(connector.operations).map(([name, o]) => {
    const tool = {
      name,
      description: o.description,
      inputSchema: {
        required: o.required,
        optional: o.optional ?? [],
        path: o.path,
      },
      destructiveHint: false,
    };
    const hash = toolHash(tool);
    const old = before.find((b) => b.name === name && b.hash === hash);
    return { ...tool, hash, mode: o.effect, enabled: old?.enabled ?? false };
  });
}

/** Secrets are sealed to tenant, destination and row, so ciphertext is useless anywhere else. */
async function storeConnection(
  tx: SQL,
  who: OperationIdentity,
  tier: Tier,
  c: {
    kind: "mcp" | "openapi" | "hermes" | Provider;
    name: string;
    url: string;
    secret: string;
    tools?: StoredTool[];
    skipped?: string[];
  },
) {
  const [count] = await tx`SELECT count(*)::int AS n FROM mcp_connections`;
  if (count.n >= actionLimits(tier).connections) return json("connection_limit", 409);
  const id = crypto.randomUUID();
  let sealed: { nonce: string; ciphertext: string } | null = null;
  if (c.secret) {
    const vault = vaultConfig();
    if (!vault) return json("vault_not_configured", 503);
    sealed = await seal(vault.raw, { ...who, provider: "mcp:" + c.url, version: id }, c.secret);
  }
  const app = c.tools ?? (isProvider(c.kind) ? catalogueTools(c.kind) : null);
  await tx`INSERT INTO mcp_connections(id,customer_id,workspace_id,kind,name,url,secret_nonce,secret_ciphertext,status,tools)
    VALUES(${id},${who.customer_id},${who.workspace_id},${c.kind},${c.name},${c.url},${sealed?.nonce ?? null},${sealed?.ciphertext ?? null},
    ${app ? "ready" : "pending"},${JSON.stringify(app ?? [])}::text::jsonb)`;
  return json(app ? "ready" : "pending", 201, { id, skipped: c.skipped ?? [] });
}

async function saveConnection(tx: SQL, who: OperationIdentity, tier: Tier, body: Input) {
  const { provider = "mcp", name, url, token = "" } = body;
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 80 ||
    typeof token !== "string" ||
    token.length > 4000 ||
    /[\r\n]/.test(token)
  )
    return json("invalid_connection", 400);
  if (provider === "hermes") {
    const origin = hermesOrigin(url);
    if (!origin || !token) return json("invalid_connection", 400);
    const tools = Object.entries(HERMES).map(([name, o]) => {
      const tool = {
        name,
        description: o.description,
        inputSchema: { required: [...o.required] },
        destructiveHint: o.effect === "change",
      };
      return { ...tool, hash: toolHash(tool), mode: o.effect, enabled: false };
    });
    return storeConnection(tx, who, tier, {
      kind: "hermes",
      name: name.trim(),
      url: origin,
      secret: token,
      tools,
    });
  }
  if (provider === "openapi") {
    const spec =
      typeof body["spec"] === "string" ? importOpenApi(body["spec"], Bun.YAML.parse) : null;
    if (!spec) return json("invalid_connection", 400);
    if (!spec.ok) return json(spec.error, 400);
    const tools = spec.operations.map((o) => {
      const tool = {
        name: o.name,
        description: o.description,
        inputSchema: o.operation,
        destructiveHint: o.destructive,
      };
      return { ...tool, hash: toolHash(tool), mode: o.effect, enabled: false };
    });
    return storeConnection(tx, who, tier, {
      kind: "openapi",
      name: name.trim(),
      url: spec.base,
      secret: token,
      tools,
      skipped: spec.skipped,
    });
  }
  if (provider === "local") {
    const server = body["server"];
    if (typeof server !== "string" || !(await localServersFor(tx, who)).includes(server))
      return json("local_server_unavailable", 404);
    return storeConnection(tx, who, tier, {
      kind: "mcp",
      name: name.trim(),
      url: localUrl(server),
      secret: "",
    });
  }
  if (provider === "mcp") {
    const target = publicUrl(url, ["https:"]);
    if (!target) return json("invalid_connection", 400);
    if (body["importReview"] === true) {
      if (target.search || target.hash) return json("invalid_connection", 400);
      const [existing] =
        await tx`SELECT id FROM mcp_connections WHERE kind='mcp' AND lower(name)=lower(${name.trim()}) AND url=${target.href} LIMIT 1`;
      if (existing) return json("connection_exists", 409);
    }
    return storeConnection(tx, who, tier, {
      kind: "mcp",
      name: name.trim(),
      url: target.href,
      secret: token,
    });
  }
  // Google accounts are only connected through Google's own consent screen.
  if (!isProvider(provider) || provider === "google" || !token)
    return json("invalid_connection", 400);
  return storeConnection(tx, who, tier, {
    kind: provider,
    name: name.trim(),
    url: CONNECTORS[provider].origin + "/",
    secret: token,
  });
}

async function startGoogle(tx: SQL, who: OperationIdentity) {
  const app = googleApp();
  const appUrl = Bun.env["PUBLIC_APP_URL"];
  if (!app || !appUrl || !vaultConfig()) return json("google_not_configured", 503);
  const state = randomSecret();
  const verifier = randomSecret();
  await tx`INSERT INTO oauth_attempts(state_hash,customer_id,workspace_id,verifier)
    VALUES(${sha256(state)},${who.customer_id},${who.workspace_id},${verifier})`;
  return json("redirect", 200, {
    url: await authorizationUrl(app, appUrl, state, verifier),
  });
}

/** The provider call happens between two short transactions, never while holding a lock. */
/** One return address serves Google and tool servers; the stored attempt says which it was. */
async function finishOAuth(
  db: SQL,
  who: OperationIdentity,
  body: Input,
  send: Send,
  oauthSend: OAuthSend,
) {
  const app = googleApp();
  const appUrl = Bun.env["PUBLIC_APP_URL"];
  const { code, state } = body;
  if (!appUrl) return json("google_not_configured", 503);
  if (typeof code !== "string" || !code || typeof state !== "string" || !state)
    return json("invalid_request", 400);
  // Deleting on read makes the state single use; RLS limits it to the customer who began.
  const [attempt] = await scoped(
    db,
    who,
    async (tx) =>
      tx`DELETE FROM oauth_attempts WHERE state_hash=${sha256(state)} AND expires_at>now() RETURNING verifier,connection_id,nonce,ciphertext`,
  );
  if (!attempt) return json("authorization_expired", 409);
  if (attempt.connection_id) {
    const vault = vaultConfig();
    if (!vault) return json("vault_not_configured", 503);
    const done = await finishSignIn(db, who, attempt as Attempt, code, {
      appUrl,
      vaultKey: vault.raw,
      send: oauthSend,
    });
    return done ? json("connected", 201) : json("authorization_failed", 502);
  }
  if (!app) return json("google_not_configured", 503);
  const refresh = await exchangeCode(app, appUrl, code, attempt.verifier, send).catch(() => null);
  if (!refresh) return json("authorization_failed", 502);
  return scoped(db, who, async (tx) => {
    const [w] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier FROM workspaces WHERE id=${who.workspace_id} FOR UPDATE`;
    return storeConnection(tx, who, w.tier as Tier, {
      kind: "google",
      name: "Google",
      url: CONNECTORS.google.origin + "/",
      secret: refresh,
    });
  });
}

async function signInToServer(db: SQL, who: OperationIdentity, id: string, oauthSend: OAuthSend) {
  const appUrl = Bun.env["PUBLIC_APP_URL"];
  const vault = vaultConfig();
  if (!appUrl || !vault) return json("oauth_not_configured", 503);
  const found = await scoped(db, who, async (tx) => {
    const [w] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE id=${who.workspace_id}`;
    if (!w?.tier || w.paused || !hasFeature(w.tier as Tier, "actions.read")) return null;
    const [c] =
      await tx`SELECT id,url FROM mcp_connections WHERE id=${id} AND kind='mcp' AND url LIKE 'https://%'`;
    return c ?? null;
  });
  if (!found) return json("not_found", 404);
  const started = await startSignIn(db, who, found, {
    appUrl,
    vaultKey: vault.raw,
    send: oauthSend,
  });
  return "url" in started ? json("redirect", 200, { url: started.url }) : json(started.error!, 409);
}

/** Tells the provider to forget the tokens before they are deleted here. */
async function revokeAtProvider(db: SQL, who: OperationIdentity, id: string, oauthSend: OAuthSend) {
  const vault = vaultConfig();
  if (!vault) return;
  const [c] = await scoped(
    db,
    who,
    async (tx) =>
      tx`SELECT id,url,secret_nonce,secret_ciphertext FROM mcp_connections WHERE id=${id} AND oauth`,
  );
  if (!c) return;
  const stored = await unseal(
    vault.raw,
    { ...who, provider: "mcp:" + c.url, version: c.id },
    c.secret_nonce,
    c.secret_ciphertext,
  );
  await revokeTokens(stored, oauthSend);
}

async function connectionCommand(
  tx: SQL,
  who: OperationIdentity,
  id: string,
  verb: string,
  body: Input,
) {
  const [c] = await tx`SELECT kind,url,tools FROM mcp_connections WHERE id=${id} FOR UPDATE`;
  if (!c) return json("not_found", 404);
  if (verb === "disconnect") {
    await tx`DELETE FROM mcp_connections WHERE id=${id}`;
    return json("disconnected");
  }
  const tools = fromJson<StoredTool[]>(c.tools);
  if (verb === "reconnect") {
    const { token } = body;
    if (typeof token !== "string" || !token || token.length > 4000 || /[\r\n]/.test(token))
      return json("invalid_connection", 400);
    // Google renews through its own consent screen.
    if (c.kind === "google") return json("use_google_sign_in", 409);
    const vault = vaultConfig();
    if (!vault) return json("vault_not_configured", 503);
    const sealed = await seal(vault.raw, { ...who, provider: "mcp:" + c.url, version: id }, token);
    await tx`UPDATE mcp_connections SET secret_nonce=${sealed.nonce},secret_ciphertext=${sealed.ciphertext},
      oauth=false,status=${c.kind === "mcp" ? "pending" : "ready"},updated_at=now() WHERE id=${id}`;
    return json("saved");
  }
  if (verb === "refresh") {
    if (c.kind === "openapi" || c.kind === "hermes")
      await tx`UPDATE mcp_connections SET status='ready',updated_at=now() WHERE id=${id}`;
    else if (isProvider(c.kind))
      await tx`UPDATE mcp_connections SET status='ready',tools=${JSON.stringify(catalogueTools(c.kind, tools))}::text::jsonb,updated_at=now() WHERE id=${id}`;
    else await tx`UPDATE mcp_connections SET status='pending',updated_at=now() WHERE id=${id}`;
    return json("pending");
  }
  const { tool, enabled, mode } = body;
  const found = tools.find((t) => t.name === tool);
  if (!found || typeof enabled !== "boolean" || (mode !== "read" && mode !== "change"))
    return json("invalid_tool", 400);
  // For catalogued apps the effect is a fact of the operation, not a customer setting.
  Object.assign(found, { enabled, ...(c.kind === "mcp" ? { mode } : {}) });
  await tx`UPDATE mcp_connections SET tools=${JSON.stringify(tools)}::text::jsonb,updated_at=now() WHERE id=${id}`;
  return json("saved");
}

async function saveWatch(tx: SQL, who: OperationIdentity, tier: Tier, body: Input) {
  const target = publicUrl(body["url"]);
  const hours = body["cadenceHours"];
  if (!target || (hours !== 1 && hours !== 24 && hours !== 168)) return json("invalid_watch", 400);
  const limit = actionLimits(tier).watches;
  if (!limit) return json("upgrade_required", 403);
  const [count] = await tx`SELECT count(*)::int AS n FROM action_watches`;
  if (count.n >= limit) return json("watch_limit", 409);
  await tx`INSERT INTO action_watches(customer_id,workspace_id,url,cadence_hours)
    VALUES(${who.customer_id},${who.workspace_id},${target.href},${hours})
    ON CONFLICT(workspace_id,url) DO UPDATE SET cadence_hours=${hours}`;
  return json("saved", 201);
}

async function overview(tx: SQL, who: OperationIdentity, tier: Tier) {
  const actions =
    await tx`SELECT id,tool,input,risk,digest,status,code,created_at FROM actions ORDER BY created_at DESC LIMIT 30`;
  const connections = await tx`SELECT c.id,c.kind,c.name,c.url,c.status,c.tools,c.updated_at,
        proof.action_id AS last_success_id,proof.completed_at AS last_success_at
      FROM mcp_connections c LEFT JOIN LATERAL (
        SELECT a.id AS action_id,a.updated_at AS completed_at FROM actions a
        WHERE a.tool IN ('mcp.call','app.call') AND a.input->>'connectionId'=c.id::text
          AND c.status='ready' AND a.status='completed' AND a.created_at>=c.updated_at
          AND EXISTS(SELECT 1 FROM action_evidence e WHERE e.action_id=a.id AND e.attempt=a.attempt AND e.kind IN ('text','result'))
        ORDER BY a.updated_at DESC LIMIT 1
      ) proof ON true ORDER BY c.created_at`;
  const watches =
    await tx`SELECT id,url,cadence_hours,next_at FROM action_watches ORDER BY created_at`;
  return json("ok", 200, {
    control: await control(tx, who),
    limits: actionLimits(tier),
    canWrite: hasFeature(tier, "actions.write"),
    watches,
    providers: [
      ...Object.entries(CONNECTORS).map(([id, c]) => ({
        id,
        label: c.label,
        setup: c.setup,

        operations: Object.entries(c.operations as Connector["operations"]).map(([name, o]) => ({
          name,
          required: o.required,
          effect: o.effect,
        })),
      })),
      {
        id: "hermes",
        label: "Hermes Agent",
        setup:
          "Connect an isolated Hermes HTTPS profile. Starting runs requires operator commissioning and explicit approval.",
        operations: Object.entries(HERMES).map(([name, o]) => ({
          name,
          required: [...o.required],
        })),
      },
    ],
    googleAvailable: !!googleApp(),
    localServers: await localServersFor(tx, who),
    actions: actions.map((a: { input: unknown }) => ({
      ...a,
      input: fromJson(a.input),
    })),
    connections: connections.map((c: { tools: unknown }) => ({
      ...c,
      tools: fromJson<StoredTool[]>(c.tools).map(
        ({ name, description, enabled, mode, destructiveHint }) => ({
          name,
          description,
          enabled,
          mode,
          destructiveHint,
        }),
      ),
    })),
  });
}

async function detail(tx: SQL, id: string) {
  const [a] =
    await tx`SELECT id,tool,input,risk,digest,status,code,attempt,created_at,updated_at FROM actions WHERE id=${id}`;
  if (!a) return json("not_found", 404);
  const events =
    await tx`SELECT id::int,kind,detail,created_at FROM action_events WHERE action_id=${id} ORDER BY id`;
  const evidence =
    await tx`SELECT id,attempt,kind,sha256,CASE WHEN kind='screenshot' THEN NULL ELSE content END AS content
    FROM action_evidence WHERE action_id=${id} ORDER BY created_at,kind`;
  return json("ok", 200, {
    action: { ...a, input: fromJson<ActionInput>(a.input) },
    events: events.map((e: { detail: unknown }) => ({
      ...e,
      detail: fromJson(e.detail),
    })),
    evidence,
  });
}

/** Text from completed actions, for use as mission source material. Null if any is unusable. */
export async function actionSources(tx: SQL, ids: string[]): Promise<string | null> {
  const parts: string[] = [];
  for (const id of ids) {
    const [e] = await tx`SELECT e.content FROM action_evidence e JOIN actions a ON a.id=e.action_id
      WHERE a.id=${id} AND a.status='completed' AND e.kind IN ('text','result') ORDER BY e.created_at DESC LIMIT 1`;
    if (!e) return null;
    parts.push(e.content.slice(0, Math.floor(6000 / ids.length)));
  }
  return parts.join("\n\n---\n\n");
}

const route = (path: string, pattern: string) =>
  new RegExp(`^/v1/actions${pattern.replaceAll(":id", `(${UUID})`)}$`, "i").exec(path);

export async function actions(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
  send: Send = (url, init) => fetch(url, { ...init, redirect: "error" }),
  oauthSend: OAuthSend = guardedSend,
): Promise<Response | null> {
  if (path !== "/v1/actions" && !path.startsWith("/v1/actions/")) return null;
  let body: Input = {};
  if (req.method === "POST") {
    const parsed: unknown = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return json("invalid_request", 400);
    body = parsed as Input;
  } else if (req.method !== "GET") return json("method_not_allowed", 405);
  if (path === "/v1/actions/oauth/finish" && req.method === "POST")
    return finishOAuth(db, who, body, send, oauthSend);
  if (req.method === "POST") {
    let found: RegExpExecArray | null;
    if ((found = route(path, "/connections/:id/signin")))
      return signInToServer(db, who, found[1]!, oauthSend);
    if ((found = route(path, "/connections/:id/disconnect")))
      await revokeAtProvider(db, who, found[1]!, oauthSend);
  }
  return scoped(db, who, async (tx) => {
    const [w] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
    if (!w?.tier) return json("not_authorized", 403);
    const tier = w.tier as Tier;
    let m: RegExpExecArray | null;
    if (req.method === "GET") {
      if (path === "/v1/actions") return overview(tx, who, tier);
      if ((m = route(path, "/evidence/:id"))) {
        const [e] =
          await tx`SELECT content,sha256 FROM action_evidence WHERE id=${m[1]!} AND kind='screenshot'`;
        if (!e) return json("not_found", 404);
        return new Response(Buffer.from(e.content, "base64"), {
          headers: {
            "content-type": "image/jpeg",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
          },
        });
      }
      if (path === "/v1/actions/authorizations")
        return json("ok", 200, { authorizations: await listAuthorizations(tx) });
      if ((m = route(path, "/:id"))) return detail(tx, m[1]!);
      return json("not_found", 404);
    }
    // Stopping and cancelling stay available even while the account is paused.
    if (path === "/v1/actions/stop" && typeof body["stopped"] === "boolean")
      return setStop(tx, who, body["stopped"]);
    if ((m = route(path, "/:id/cancel"))) return command(tx, who, m[1]!, "cancel", body);
    if ((m = route(path, "/watches/:id/remove"))) {
      const [row] = await tx`DELETE FROM action_watches WHERE id=${m[1]!} RETURNING id`;
      return row ? json("removed") : json("not_found", 404);
    }
    if ((m = route(path, "/authorizations/:id/revoke")))
      return (await revoke(tx, m[1]!)).length ? json("revoked") : json("not_found", 404);
    if ((m = route(path, "/:id/delete"))) return command(tx, who, m[1]!, "delete", body);
    if ((m = route(path, "/connections/:id/disconnect")))
      return connectionCommand(tx, who, m[1]!, "disconnect", body);
    if (w.paused) return json("not_authorized", 403);
    if (path === "/v1/actions") return request(tx, who, tier, body);
    if ((m = route(path, "/:id/authorize"))) {
      if (!hasFeature(tier, "actions.write")) return json("upgrade_required", 403);
      return command(tx, who, m[1]!, "authorize", body);
    }
    if (path === "/v1/actions/oauth/google/start") return startGoogle(tx, who);
    if (path === "/v1/actions/watches") return saveWatch(tx, who, tier, body);
    if (path === "/v1/actions/autonomy") {
      const { autonomy } = body;
      if (autonomy !== "ask_always" && autonomy !== "read_automatically")
        return json("invalid_autonomy", 400);
      await control(tx, who);
      await tx`UPDATE action_controls SET autonomy=${autonomy} WHERE workspace_id=${who.workspace_id}`;
      return json("saved");
    }
    if (path === "/v1/actions/connections") return saveConnection(tx, who, tier, body);
    if ((m = route(path, "/connections/:id/(tools|refresh|reconnect)")))
      return connectionCommand(tx, who, m[1]!, m[2]!.toLowerCase(), body);
    if ((m = route(path, "/:id/(approve|reconcile)")))
      return command(tx, who, m[1]!, m[2]!.toLowerCase(), body);
    return json("not_found", 404);
  });
}
