import type { SQL } from "bun";
import { diagnose, onboarding, SUPPORT_GUIDE, type Facts } from "../../src/domain/success";
import type { Tier } from "../../src/domain/types";
import { connectionOptions, vaultConfig } from "./connections";
import { complete, dailyLimit, inferenceConfiguration, scoped } from "./gateway";
import { workerHealth } from "./health";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Only counts, names and states: nothing here is content or a secret. */
async function facts(db: SQL, who: OperationIdentity): Promise<Facts> {
  const [w] =
    await db`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id}`;
  const providers = await connectionOptions(db, who, vaultConfig());
  const models =
    (inferenceConfiguration()?.models.length ?? 0) +
    providers.filter((p) => p.configured).reduce((n, p) => n + p.models.length, 0);
  return scoped(db, who, async (tx) => {
    const [n] = await tx`SELECT
      (SELECT count(*) FROM memory_records WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id})::int AS memories,
      (SELECT count(*) FROM workflows WHERE archived_at IS NULL)::int AS automations,
      (SELECT count(*) FROM workflows WHERE suspended_at IS NOT NULL AND archived_at IS NULL)::int AS suspended,
      (SELECT count(*) FROM actions WHERE status='outcome_uncertain')::int AS uncertain,
      (SELECT count(*) FROM actions WHERE status='awaiting_approval')::int
        + (SELECT count(*) FROM workflow_approvals WHERE status='pending' AND expires_at>now())::int AS approvals,
      (SELECT count(*) FROM workflow_runs WHERE status IN ('queued','running')
        AND wake_at<now()-interval '10 minutes'
        AND (lease_expires_at IS NULL OR lease_expires_at<now()))::int AS stuck,
      (SELECT count(*) FROM inference_runs WHERE created_at>=date_trunc('day',now()) AND status<>'released')::int AS today,
      (SELECT count(*) FROM push_subscriptions)::int AS devices,
      COALESCE((SELECT stopped FROM action_controls WHERE workspace_id=${who.workspace_id}),false) AS stopped`;
    const connections = await tx`SELECT name,status FROM mcp_connections ORDER BY name LIMIT 50`;
    return {
      tier: w?.tier ?? null,
      paused: !!w?.paused,
      models,
      memories: n.memories,
      automations: n.automations,
      connections: [...connections],
      stoppedWorkers: (await workerHealth(tx)).filter((x) => !x.alive).map((x) => x.name),
      stuckRuns: n.stuck,
      suspended: n.suspended,
      uncertainActions: n.uncertain,
      pendingApprovals: n.approvals,
      actionsStopped: n.stopped,
      requestsToday: n.today,
      dailyLimit: w?.tier ? dailyLimit(w.tier as Tier) : null,
      devicesWithAlerts: n.devices,
    };
  });
}

export async function success(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
  send = complete,
): Promise<Response | null> {
  if (!path.startsWith("/v1/success")) return null;
  const contact = Bun.env["TRINITY_SUPPORT_EMAIL"] || null;
  if (path === "/v1/success" && req.method === "GET") {
    const known = await facts(db, who);
    return json("ok", 200, { problems: diagnose(known), steps: onboarding(known), contact });
  }
  if (path !== "/v1/success/ask" || req.method !== "POST") return json("not_found", 404);
  const { requestId, question } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (
    !uuid(requestId) ||
    typeof question !== "string" ||
    !question.trim() ||
    question.length > 2000
  )
    return json("invalid_question", 400);
  const known = await facts(db, who);
  if (!known.tier || known.paused) return json("not_authorized", 403);
  const result = await send(db, who, known.tier as Tier, {
    requestId,
    system: SUPPORT_GUIDE,
    message: JSON.stringify({ question, currentProblems: diagnose(known), supportEmail: contact }),
    maxInputTokens: 8000,
    maxOutputTokens: 700,
  });
  return result.ok
    ? json("ok", 200, { text: result.text })
    : json(result.code, result.code === "budget_exceeded" ? 429 : 503);
}
