import type { SQL } from "bun";
import { allowChild } from "./studio-policy";
import {
  actionLimits,
  canMove,
  canonical,
  mcpRisk,
  TOOLS,
  usesConnection,
  type ActionInput,
  type ActionStatus,
  type McpToolGrant,
  type ToolId,
} from "../../src/domain/actions/registry";
import { hasFeature } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import { unseal } from "./connections";
import { scoped } from "./gateway";
import { accessToken, guardedSend, type OAuthSend } from "./mcp-oauth";
import type { OperationIdentity } from "./operations";
import {
  ActionError,
  type Evidence,
  type RuntimeAdapter,
  type RuntimeContext,
} from "./runtimes/contract";
import type { DiscoveredTool } from "./runtimes/mcp";

const fromJson = <T>(value: unknown): T =>
  (typeof value === "string" ? JSON.parse(value) : value) as T;
export const sha256 = (value: string) => new Bun.CryptoHasher("sha256").update(value).digest("hex");

export interface StoredTool extends DiscoveredTool, McpToolGrant {
  hash: string;
}
export const toolHash = (t: DiscoveredTool) =>
  sha256(canonical([t.name, t.description, t.inputSchema, t.destructiveHint]));

/** An approval covers exactly this tool version, input and (for MCP) tool definition. */
export const digestOf = (tool: ToolId, input: ActionInput, definition = "") =>
  sha256(canonical([tool, TOOLS[tool].version, input, definition]));

export async function note(
  tx: SQL,
  who: OperationIdentity,
  actionId: string,
  kind: string,
  detail: object = {},
) {
  await tx`INSERT INTO action_events(action_id,customer_id,workspace_id,kind,detail)
    VALUES(${actionId},${who.customer_id},${who.workspace_id},${kind},${JSON.stringify(detail)}::text::jsonb)`;
}

/** The only writer of action status. */
export async function move(
  tx: SQL,
  who: OperationIdentity,
  actionId: string,
  to: ActionStatus,
  code: string | null = null,
): Promise<boolean> {
  const [a] = await tx`SELECT status FROM actions WHERE id=${actionId} FOR UPDATE`;
  if (!a || !canMove(a.status, to)) return false;
  await tx`UPDATE actions SET status=${to}, code=${code}, lease_owner=NULL, lease_expires_at=NULL,
    updated_at=now() WHERE id=${actionId}`;
  await note(tx, who, actionId, to, code ? { code } : {});
  return true;
}

export async function mcpTool(tx: SQL, connectionId: string, name: string) {
  const [c] =
    await tx`SELECT id,kind,url,oauth,secret_nonce,secret_ciphertext,status,tools FROM mcp_connections WHERE id=${connectionId}`;
  if (!c || c.status !== "ready") return null;
  const tool = fromJson<StoredTool[]>(c.tools).find((t) => t.name === name);
  return tool ? { connection: c, tool } : null;
}

export interface StoredConnection {
  id: string;
  kind: string;
  url: string;
  nonce: string | null;
  ciphertext: string | null;
  oauth?: boolean;
  /** For imported APIs: the operation the permission was granted for. */
  operation?: unknown;
  expectedToolHash?: string;
}

/** Old evidence is removed automatically; the action and its history remain. */
export const EVIDENCE_DAYS = 30;

/** Turns due watches into ordinary read actions, so they obey the same limits and stop. */
async function scheduleWatches(tx: SQL, who: OperationIdentity, tier: Tier, now: Date) {
  const due =
    await tx`SELECT id,url,cadence_hours FROM action_watches WHERE next_at<=${now.toISOString()}
      AND id IN (SELECT id FROM action_watches ORDER BY created_at,id LIMIT ${actionLimits(tier).watches}) ORDER BY next_at LIMIT 5 FOR UPDATE`;
  for (const w of due) {
    const input = { url: w.url as string };
    const [a] =
      await tx`INSERT INTO actions(customer_id,workspace_id,request_id,tool,input,risk,digest,status,approved_at,watch_id)
      VALUES(${who.customer_id},${who.workspace_id},${crypto.randomUUID()},'browser.read',${JSON.stringify(input)}::text::jsonb,1,
      ${digestOf("browser.read", input)},'queued',now(),${w.id}) RETURNING id`;
    await note(tx, who, a.id, "requested", { decision: "watch" });
    await tx`UPDATE action_watches SET next_at=${new Date(now.getTime() + w.cadence_hours * 3_600_000).toISOString()} WHERE id=${w.id}`;
  }
}

/** Notifies only on a real change in page text, once per distinct version. */
async function compareWatch(
  tx: SQL,
  who: OperationIdentity,
  watchId: string,
  evidence: Evidence[],
) {
  const text = evidence.find((e) => e.kind === "text")?.content;
  const [w] = await tx`SELECT url,last_sha FROM action_watches WHERE id=${watchId} FOR UPDATE`;
  if (!w || text === undefined) return;
  const hash = sha256(text);
  if (w.last_sha && w.last_sha !== hash)
    await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body)
      VALUES(${who.customer_id},${who.workspace_id},'personal',${`watch:${watchId}:${hash}`},'A watched page changed',${w.url})
      ON CONFLICT(workspace_id,source_key) DO NOTHING`;
  await tx`UPDATE action_watches SET last_sha=${hash} WHERE id=${watchId}`;
}

interface Job {
  id: string;
  tool: ToolId;
  input: ActionInput;
  attempt: number;
  connection?: StoredConnection;
}

/** Claims one action under the workspace lock, re-checking every permission at execution time. */
async function claim(
  db: SQL,
  who: OperationIdentity,
  worker: string,
  now: Date,
): Promise<Job | null> {
  return scoped(db, who, async (tx) => {
    const [w] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
    if (!w?.tier) return null;
    // A lost worker may or may not have acted. Only side-effect free work is repeated.
    const stale =
      await tx`SELECT id,tool,risk,attempt FROM actions WHERE status='executing' AND lease_expires_at<${now.toISOString()} FOR UPDATE`;
    for (const a of stale) {
      const safe = a.risk <= 1;
      const retry = safe && a.attempt <= TOOLS[a.tool as ToolId].maxRetries;
      await move(
        tx,
        who,
        a.id,
        retry ? "queued" : safe ? "failed" : "outcome_uncertain",
        "lease_expired",
      );
    }
    const overdue =
      await tx`SELECT id FROM actions WHERE status IN ('queued','awaiting_approval') AND expires_at<${now.toISOString()}`;
    for (const a of overdue) await move(tx, who, a.id, "expired");
    const [control] =
      await tx`SELECT stopped FROM action_controls WHERE workspace_id=${who.workspace_id}`;
    await tx`DELETE FROM action_evidence WHERE created_at<now()-make_interval(days=>${EVIDENCE_DAYS})`;
    await tx`DELETE FROM oauth_attempts WHERE expires_at<now()`;
    if (w.paused || control?.stopped) return null;
    if (hasFeature(w.tier as Tier, "actions.write"))
      await scheduleWatches(tx, who, w.tier as Tier, now);
    const [busy] = await tx`SELECT count(*)::int AS n FROM actions WHERE status='executing'`;
    if (busy.n) return null;
    const [a] =
      await tx`SELECT a.id,a.tool,a.input,a.risk,a.digest,a.approved_at,a.request_id FROM actions a
      WHERE a.status='queued' AND NOT EXISTS(
        SELECT 1 FROM workflow_invocations i JOIN workflow_runs r ON r.id=i.run_id
        JOIN workflows f ON f.id=r.workflow_id
        WHERE i.request_id=a.request_id AND (r.status NOT IN ('queued','running','waiting')
          OR r.generation<>i.generation OR NOT f.enabled OR f.archived_at IS NOT NULL))
      ORDER BY a.created_at LIMIT 1 FOR UPDATE OF a`;
    if (!a) return null;
    if (!(await allowChild(tx, a.request_id))) return null;
    const tool = a.tool as ToolId;
    const input = fromJson<ActionInput>(a.input);
    const refuse = async (code: string) => (await move(tx, who, a.id, "failed", code), null);
    const tier = w.tier as Tier;
    if (!hasFeature(tier, a.risk > 1 ? "actions.write" : "actions.read"))
      return refuse("upgrade_required");
    const [today] =
      await tx`SELECT count(*)::int AS n FROM actions WHERE attempt>0 AND updated_at>=date_trunc('day',now())`;
    if (today.n >= actionLimits(tier).dailyActions) return refuse("daily_action_limit");
    let definition = "";
    let connection: Job["connection"];
    if (usesConnection(tool)) {
      const call = input as { connectionId: string; tool: string };
      // After a downgrade only the oldest connections the plan allows stay usable.
      const [kept] =
        await tx`SELECT 1 AS ok FROM (SELECT id FROM mcp_connections ORDER BY created_at,id
        LIMIT ${actionLimits(tier).connections}) c WHERE id=${call.connectionId}`;
      if (!kept) return refuse("connection_limit");
      const found = await mcpTool(tx, call.connectionId, call.tool);
      if (!found || mcpRisk(found.tool) > a.risk) return refuse("tool_changed_or_disabled");
      definition = found.tool.hash;
      const c = found.connection;
      connection = {
        id: c.id,
        kind: c.kind,
        url: c.url,
        nonce: c.secret_nonce,
        ciphertext: c.secret_ciphertext,
        oauth: c.oauth,
        ...(c.kind === "openapi" ? { operation: found.tool.inputSchema } : {}),
        ...(c.kind === "mcp" ? { expectedToolHash: definition } : {}),
      };
    }
    if (digestOf(tool, input, definition) !== a.digest) return refuse("approval_mismatch");
    await tx`UPDATE actions SET status='executing',attempt=attempt+1,lease_owner=${worker},
      lease_expires_at=${new Date(now.getTime() + TOOLS[tool].timeoutMs + 30_000).toISOString()},
      updated_at=now() WHERE id=${a.id}`;
    const [{ attempt }] = await tx`SELECT attempt FROM actions WHERE id=${a.id}`;
    await note(tx, who, a.id, "executing", { attempt });
    return {
      id: a.id,
      tool,
      input,
      attempt,
      ...(connection ? { connection } : {}),
    };
  });
}

/** Secrets are decrypted here, just before use, and only ever held in memory. */
export async function openSecret(
  who: OperationIdentity,
  c: StoredConnection,
  vaultKey: string | undefined,
  renew?: { db: SQL; send: OAuthSend },
): Promise<NonNullable<RuntimeContext["connection"]>> {
  const operation = {
    ...(c.operation ? { operation: c.operation } : {}),
    ...(c.expectedToolHash ? { expectedToolHash: c.expectedToolHash } : {}),
  };
  if (!c.ciphertext) return { url: c.url, kind: c.kind, ...operation };
  if (!vaultKey) throw new ActionError("vault_unavailable", false);
  const secret = await unseal(
    vaultKey,
    { ...who, provider: "mcp:" + c.url, version: c.id },
    c.nonce!,
    c.ciphertext,
  );
  if (c.oauth) {
    const access = renew
      ? await accessToken(renew.db, who, c, secret, { vaultKey, send: renew.send })
      : null;
    if (!access) throw new ActionError("authorization_expired", false);
    return { url: c.url, kind: c.kind, secret: access, ...operation };
  }
  return { url: c.url, kind: c.kind, secret, ...operation };
}

export interface EngineOptions {
  runtimes: RuntimeAdapter[];
  vaultKey?: string;
  /** How expired OAuth tokens are renewed; defaults to the egress-guarded sender. */
  oauthSend?: OAuthSend;
  pollMs?: number;
}

/** Executes at most one action for a tenant. No database transaction is held while it runs. */
export async function runActions(
  db: SQL,
  who: OperationIdentity,
  worker: string,
  options: EngineOptions,
  now = new Date(),
): Promise<boolean> {
  const job = await claim(db, who, worker, now);
  if (!job) return false;
  const tool = TOOLS[job.tool];
  const stop = new AbortController();
  const timeout = setTimeout(() => stop.abort(), tool.timeoutMs);
  const watch = setInterval(() => {
    void scoped(db, who, async (tx) => {
      const [row] =
        await tx`SELECT a.request_id FROM actions a JOIN workspaces w ON w.id=a.workspace_id
        LEFT JOIN action_controls c ON c.workspace_id=a.workspace_id
        WHERE a.id=${job.id} AND a.status='executing' AND NOT w.paused AND NOT COALESCE(c.stopped,false)
        AND NOT EXISTS(SELECT 1 FROM action_events e WHERE e.action_id=a.id AND e.kind='cancel_requested')`;
      if (!row || !(await allowChild(tx, row.request_id))) stop.abort();
    }).catch(() => console.error(JSON.stringify({ event: "stop_check_failed", action: job.id })));
  }, options.pollMs ?? 1000);
  const started = Date.now();
  let evidence: Evidence[] = [];
  let failure: ActionError | null = null;
  try {
    const runtime = options.runtimes.find((r) => r.tools.includes(job.tool));
    if (!runtime) throw new ActionError("runtime_unavailable", false);
    const connection = job.connection
      ? await openSecret(who, job.connection, options.vaultKey, {
          db,
          send: options.oauthSend ?? guardedSend,
        })
      : undefined;
    evidence = await runtime.execute(job.tool, job.input, {
      signal: stop.signal,
      actionId: job.id,
      workspaceId: who.workspace_id,
      ...(connection ? { connection } : {}),
    });
  } catch (error) {
    failure =
      error instanceof ActionError ? error : new ActionError("runtime_failed", tool.sideEffects);
    evidence = failure.evidence;
  } finally {
    clearTimeout(timeout);
    clearInterval(watch);
  }
  await scoped(db, who, async (tx) => {
    await tx`SELECT id FROM workspaces WHERE id=${who.workspace_id} FOR UPDATE`;
    const [a] = await tx`SELECT risk,watch_id FROM actions WHERE id=${job.id} AND status='executing'
      AND lease_owner=${worker} AND attempt=${job.attempt} FOR UPDATE`;
    if (!a) return;
    for (const e of evidence)
      await tx`INSERT INTO action_evidence(action_id,customer_id,workspace_id,attempt,kind,content,sha256)
        VALUES(${job.id},${who.customer_id},${who.workspace_id},${job.attempt},${e.kind},${e.content},${sha256(e.content)})`;
    const reading = a.risk <= 1;
    const expired = ["credential_rejected", "authorization_expired"].includes(failure?.code ?? "");
    const changed = failure?.code === "mcp_catalog_changed";
    if ((expired || changed) && job.connection) {
      // Stop using it and say so; the owner reconnects with a new token.
      const [c] =
        await tx`UPDATE mcp_connections SET status=${changed ? "pending" : "error"},updated_at=now(),
        tools=CASE WHEN ${changed} THEN COALESCE((SELECT jsonb_agg(jsonb_set(e,'{enabled}','false'::jsonb))
          FROM jsonb_array_elements(tools) e),'[]'::jsonb) ELSE tools END
        WHERE id=${job.connection.id} AND status='ready' AND secret_nonce IS NOT DISTINCT FROM ${job.connection.nonce}
          AND secret_ciphertext IS NOT DISTINCT FROM ${job.connection.ciphertext} RETURNING name`;
      if (c)
        await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body)
          VALUES(${who.customer_id},${who.workspace_id},'personal',${`reconnect:${job.connection.id}:${job.id}`},
          ${changed ? "A connection changed; review its permissions again" : "A connection needs to be renewed"},${c.name})
          ON CONFLICT(workspace_id,source_key) DO NOTHING`;
    }
    const next: ActionStatus = !failure
      ? "completed"
      : failure.effectsPossible && !reading
        ? "outcome_uncertain"
        : reading &&
            !expired &&
            !changed &&
            failure.code !== "stopped" &&
            job.attempt <= tool.maxRetries
          ? "queued"
          : "failed";
    await move(tx, who, job.id, next, failure?.code ?? null);
    if (next === "completed" && a.watch_id) await compareWatch(tx, who, a.watch_id, evidence);
  });
  console.info(
    JSON.stringify({
      event: "action_finished",
      action: job.id,
      tool: job.tool,
      ms: Date.now() - started,
      code: failure?.code ?? "ok",
    }),
  );
  return true;
}
