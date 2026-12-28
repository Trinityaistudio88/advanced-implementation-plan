import type { SQL } from "bun";
import { publicUrl } from "../../src/domain/actions/network";
import {
  actionLimits,
  decide,
  mcpRisk,
  parseInput,
  TOOLS,
  type ActionInput,
  type Autonomy,
  type Risk,
  type ToolId,
} from "../../src/domain/actions/registry";
import { hasFeature } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import { digestOf, mcpTool, move, note, type StoredTool } from "./action-engine";
import { seal, vaultConfig } from "./connections";
import { scoped } from "./gateway";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const uuid = (v: unknown): v is string =>
  typeof v === "string" && new RegExp(`^${UUID}$`, "i").test(v);
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
type Input = Record<string, unknown>;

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
  const [existing] = await tx`SELECT id FROM actions WHERE request_id=${requestId}`;
  if (existing) return json("duplicate_request", 409, { id: existing.id });
  const [recent] =
    await tx`SELECT count(*)::int AS n FROM actions WHERE created_at>now()-interval '1 hour'`;
  if (recent.n >= 60) return json("rate_limited", 429);
  const { stopped, autonomy } = await control(tx, who);
  if (stopped) return json("actions_stopped", 409);
  let risk: Risk = TOOLS[id].risk;
  let definition = "";
  if (id === "mcp.call") {
    const call = input as { connectionId: string; tool: string };
    const found = uuid(call.connectionId) ? await mcpTool(tx, call.connectionId, call.tool) : null;
    if (!found) return json("tool_unavailable", 404);
    risk = mcpRisk(found.tool);
    definition = found.tool.hash;
  }
  const decision = decide(risk, autonomy);
  if (decision === "denied") return json("tool_not_enabled", 403);
  if (!hasFeature(tier, risk > 1 ? "actions.write" : "actions.read"))
    return json("upgrade_required", 403);
  const digest = digestOf(id, input, definition);
  const status = decision === "automatic" ? "queued" : "awaiting_approval";
  const [row] =
    await tx`INSERT INTO actions(customer_id,workspace_id,request_id,tool,input,risk,digest,status,approved_at)
    VALUES(${who.customer_id},${who.workspace_id},${requestId},${id},${JSON.stringify(input)}::text::jsonb,${risk},${digest},${status},
    ${decision === "automatic" ? new Date().toISOString() : null}) RETURNING id`;
  await note(tx, who, row.id, "requested", { decision, risk });
  return json(status, 201, { id: row.id, digest, risk, decision });
}

async function command(tx: SQL, who: OperationIdentity, id: string, verb: string, body: Input) {
  const [a] = await tx`SELECT status,digest,risk FROM actions WHERE id=${id} FOR UPDATE`;
  if (!a) return json("not_found", 404);
  if (verb === "approve") {
    if (a.status !== "awaiting_approval") return json("illegal_state", 409);
    if ((await control(tx, who)).stopped) return json("actions_stopped", 409);
    // The customer approves the exact values they were shown, not merely an identifier.
    if (body["digest"] !== a.digest) return json("approval_mismatch", 409);
    if (a.risk >= 4 && body["confirm"] !== "CONFIRM") return json("confirmation_required", 409);
    await tx`UPDATE actions SET approved_at=now() WHERE id=${id}`;
    await move(tx, who, id, "queued");
    return json("queued");
  }
  if (verb === "cancel") {
    // A running action is only signalled; its worker records the evidence and what is known.
    if (a.status === "executing") {
      await note(tx, who, id, "cancel_requested");
      return json("cancel_requested");
    }
    return (await move(tx, who, id, "cancelled")) ? json("cancelled") : json("illegal_state", 409);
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
    const open = await tx`SELECT id FROM actions WHERE status IN ('queued','awaiting_approval')`;
    for (const a of open) await move(tx, who, a.id, "cancelled", "emergency_stop");
  }
  return json("ok", 200, { stopped });
}

async function saveConnection(tx: SQL, who: OperationIdentity, tier: Tier, body: Input) {
  const { name, url, token = "" } = body;
  const target = publicUrl(url, ["https:"]);
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 80 ||
    !target ||
    typeof token !== "string" ||
    token.length > 4000 ||
    /[\r\n]/.test(token)
  )
    return json("invalid_connection", 400);
  const [count] = await tx`SELECT count(*)::int AS n FROM mcp_connections`;
  if (count.n >= actionLimits(tier).connections) return json("connection_limit", 409);
  const id = crypto.randomUUID();
  let sealed: { nonce: string; ciphertext: string } | null = null;
  if (token) {
    const vault = vaultConfig();
    if (!vault) return json("vault_not_configured", 503);
    // Binding to tenant, URL and row means the ciphertext is useless anywhere else.
    sealed = await seal(vault.raw, { ...who, provider: "mcp:" + target.href, version: id }, token);
  }
  await tx`INSERT INTO mcp_connections(id,customer_id,workspace_id,name,url,secret_nonce,secret_ciphertext)
    VALUES(${id},${who.customer_id},${who.workspace_id},${name.trim()},${target.href},${sealed?.nonce ?? null},${sealed?.ciphertext ?? null})`;
  return json("pending", 201, { id });
}

async function connectionCommand(tx: SQL, id: string, verb: string, body: Input) {
  const [c] = await tx`SELECT tools FROM mcp_connections WHERE id=${id} FOR UPDATE`;
  if (!c) return json("not_found", 404);
  if (verb === "disconnect") {
    await tx`DELETE FROM mcp_connections WHERE id=${id}`;
    return json("disconnected");
  }
  if (verb === "refresh") {
    await tx`UPDATE mcp_connections SET status='pending' WHERE id=${id}`;
    return json("pending");
  }
  const { tool, enabled, mode } = body;
  const tools = fromJson<StoredTool[]>(c.tools);
  const found = tools.find((t) => t.name === tool);
  if (!found || typeof enabled !== "boolean" || (mode !== "read" && mode !== "change"))
    return json("invalid_tool", 400);
  Object.assign(found, { enabled, mode });
  await tx`UPDATE mcp_connections SET tools=${JSON.stringify(tools)}::text::jsonb,updated_at=now() WHERE id=${id}`;
  return json("saved");
}

async function overview(tx: SQL, who: OperationIdentity, tier: Tier) {
  const actions =
    await tx`SELECT id,tool,input,risk,digest,status,code,created_at FROM actions ORDER BY created_at DESC LIMIT 30`;
  const connections =
    await tx`SELECT id,name,url,status,tools FROM mcp_connections ORDER BY created_at`;
  return json("ok", 200, {
    control: await control(tx, who),
    limits: actionLimits(tier),
    canWrite: hasFeature(tier, "actions.write"),
    actions: actions.map((a: { input: unknown }) => ({ ...a, input: fromJson(a.input) })),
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
    events: events.map((e: { detail: unknown }) => ({ ...e, detail: fromJson(e.detail) })),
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
): Promise<Response | null> {
  if (path !== "/v1/actions" && !path.startsWith("/v1/actions/")) return null;
  let body: Input = {};
  if (req.method === "POST") {
    const parsed: unknown = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return json("invalid_request", 400);
    body = parsed as Input;
  } else if (req.method !== "GET") return json("method_not_allowed", 405);
  return scoped(db, who, async (tx) => {
    const [w] =
      await tx`SELECT tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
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
      if ((m = route(path, "/:id"))) return detail(tx, m[1]!);
      return json("not_found", 404);
    }
    // Stopping and cancelling stay available even while the account is paused.
    if (path === "/v1/actions/stop" && typeof body["stopped"] === "boolean")
      return setStop(tx, who, body["stopped"]);
    if ((m = route(path, "/:id/cancel"))) return command(tx, who, m[1]!, "cancel", body);
    if ((m = route(path, "/connections/:id/disconnect")))
      return connectionCommand(tx, m[1]!, "disconnect", body);
    if (w.paused) return json("not_authorized", 403);
    if (path === "/v1/actions") return request(tx, who, tier, body);
    if (path === "/v1/actions/autonomy") {
      const { autonomy } = body;
      if (autonomy !== "ask_always" && autonomy !== "read_automatically")
        return json("invalid_autonomy", 400);
      await control(tx, who);
      await tx`UPDATE action_controls SET autonomy=${autonomy} WHERE workspace_id=${who.workspace_id}`;
      return json("saved");
    }
    if (path === "/v1/actions/connections") return saveConnection(tx, who, tier, body);
    if ((m = route(path, "/connections/:id/(tools|refresh)")))
      return connectionCommand(tx, m[1]!, m[2]!.toLowerCase(), body);
    if ((m = route(path, "/:id/(approve|reconcile)")))
      return command(tx, who, m[1]!, m[2]!.toLowerCase(), body);
    return json("not_found", 404);
  });
}
