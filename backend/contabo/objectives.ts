import type { SQL } from "bun";
import {
  canComplete,
  newCriteria,
  OBJECTIVE_LIMITS,
  progress,
  type Criterion,
} from "../../src/domain/objectives";
import { complete, scoped, type Complete } from "./gateway";
import { verifyObjective } from "./objective-verify";
import { AUTOPILOT_LIMITS } from "./studio-missions";
import type { OperationIdentity } from "./operations";
import { canExecuteStudio, lockWorkspace } from "./studio-policy";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const isUuid = (v: unknown): v is string =>
  typeof v === "string" && new RegExp(`^${UUID}$`, "i").test(v);
const ROUTE = new RegExp(
  `^/v1/objectives/(${UUID})/(link|evidence|update|complete|abandon|verify|autopilot)$`,
  "i",
);

async function note(tx: SQL, who: OperationIdentity, id: string, kind: string, detail = {}) {
  await tx`INSERT INTO objective_events(objective_id,customer_id,workspace_id,kind,detail)
    VALUES(${id},${who.customer_id},${who.workspace_id},${kind},${JSON.stringify(detail)}::text::jsonb)`;
}

async function overview(tx: SQL) {
  const rows =
    await tx`SELECT id,title,criteria,deadline::text,next_action,priority,risks,status,updated_at,autopilot_per_day,autopilot_until
    FROM objectives ORDER BY (status='active') DESC, priority, updated_at DESC LIMIT 50`;
  const links = await tx`SELECT objective_id,workflow_id,days_before FROM objective_workflows`;
  // Only completed runs of linked workflows can serve as evidence.
  const runs = await tx`SELECT l.objective_id,r.id,w.name,r.updated_at FROM objective_workflows l
    JOIN workflow_runs r ON r.workflow_id=l.workflow_id AND r.status='completed'
    JOIN workflows w ON w.id=r.workflow_id ORDER BY r.updated_at DESC LIMIT 200`;
  return json("ok", 200, {
    objectives: rows.map((o: { id: string; criteria: unknown }) => {
      const criteria = fromJson<Criterion[]>(o.criteria);
      return {
        ...o,
        criteria,
        progress: progress(criteria),
        workflowIds: links
          .filter((l: { objective_id: string }) => l.objective_id === o.id)
          .map((l: { workflow_id: string }) => l.workflow_id),
        triggers: Object.fromEntries(
          links
            .filter((l: { objective_id: string }) => l.objective_id === o.id)
            .map((l: { workflow_id: string; days_before: number | null }) => [
              l.workflow_id,
              l.days_before,
            ]),
        ),
        evidence: runs.filter((r: { objective_id: string }) => r.objective_id === o.id),
      };
    }),
  });
}

const optionalDate = (v: unknown) =>
  v === null ||
  v === undefined ||
  v === "" ||
  (typeof v === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    new Date(v).toISOString().startsWith(v));

async function create(tx: SQL, who: OperationIdentity, body: Record<string, unknown>) {
  const title = typeof body["title"] === "string" ? body["title"].trim() : "";
  const criteria = newCriteria(body["criteria"]);
  if (
    !title ||
    title.length > OBJECTIVE_LIMITS.text ||
    !criteria ||
    !optionalDate(body["deadline"])
  )
    return json("invalid_objective", 400);
  const [open] = await tx`SELECT count(*)::int AS n FROM objectives WHERE status='active'`;
  if (open.n >= OBJECTIVE_LIMITS.open) return json("objective_limit", 409);
  const [row] = await tx`INSERT INTO objectives(customer_id,workspace_id,title,criteria,deadline)
    VALUES(${who.customer_id},${who.workspace_id},${title},${JSON.stringify(criteria)}::text::jsonb,
      ${(body["deadline"] as string) || null}) RETURNING id`;
  await note(tx, who, row.id, "created");
  return json("saved", 201, { id: row.id });
}

async function command(
  tx: SQL,
  who: OperationIdentity,
  id: string,
  verb: string,
  body: Record<string, unknown>,
) {
  const [o] = await tx`SELECT criteria,status FROM objectives WHERE id=${id} FOR UPDATE`;
  if (!o) return json("not_found", 404);
  if (o.status !== "active") return json("illegal_state", 409);
  const criteria = fromJson<Criterion[]>(o.criteria);
  if (verb === "link") {
    if (!isUuid(body["workflowId"])) return json("invalid_request", 400);
    const [w] =
      await tx`SELECT id FROM workflows WHERE id=${body["workflowId"]} AND archived_at IS NULL`;
    if (!w) return json("not_found", 404);
    const [n] =
      await tx`SELECT count(*)::int AS n FROM objective_workflows WHERE objective_id=${id}`;
    if (n.n >= OBJECTIVE_LIMITS.workflows) return json("objective_limit", 409);
    await tx`INSERT INTO objective_workflows(objective_id,workflow_id,customer_id,workspace_id)
      VALUES(${id},${w.id},${who.customer_id},${who.workspace_id}) ON CONFLICT DO NOTHING`;
    const days = body["daysBefore"];
    if (days !== undefined) {
      if (
        days !== null &&
        !(Number.isInteger(days) && (days as number) >= 0 && (days as number) <= 90)
      )
        return json("invalid_request", 400);
      await tx`UPDATE objective_workflows SET days_before=${days as number | null}
        WHERE objective_id=${id} AND workflow_id=${w.id}`;
    }
    await note(tx, who, id, "linked", { workflowId: w.id, daysBefore: days });
  } else if (verb === "evidence") {
    const criterion = criteria[Number(body["index"])];
    if (!criterion || !isUuid(body["runId"])) return json("invalid_request", 400);
    const [run] = await tx`SELECT r.id FROM workflow_runs r JOIN objective_workflows l
      ON l.workflow_id=r.workflow_id AND l.objective_id=${id}
      WHERE r.id=${body["runId"]} AND r.status='completed'`;
    if (!run) return json("evidence_not_verified", 409);
    criterion.runId = run.id;
    criterion.metAt = new Date().toISOString();
    await tx`UPDATE objectives SET criteria=${JSON.stringify(criteria)}::text::jsonb WHERE id=${id}`;
    await note(tx, who, id, "criterion_met", { index: Number(body["index"]), runId: run.id });
  } else if (verb === "autopilot") {
    const { perDay, days } = body;
    const within = (v: unknown, max: number) =>
      Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
    if (!within(perDay, AUTOPILOT_LIMITS.perDay) || !within(days, AUTOPILOT_LIMITS.days))
      return json("invalid_request", 400);
    const on = (perDay as number) > 0 && (days as number) > 0;
    await tx`UPDATE objectives SET autopilot_per_day=${on ? (perDay as number) : null},
      autopilot_until=CASE WHEN ${on} THEN now()+make_interval(days=>${days as number}) END
      WHERE id=${id}`;
    await note(tx, who, id, "autopilot", { perDay, days });
  } else if (verb === "update" && body["nextAction"] === undefined) {
    const { priority, risks } = body;
    if (priority !== undefined && ![1, 2, 3].includes(priority as number))
      return json("invalid_request", 400);
    if (risks !== undefined && (typeof risks !== "string" || risks.length > 2000))
      return json("invalid_request", 400);
    if (priority === undefined && risks === undefined) return json("invalid_request", 400);
    await tx`UPDATE objectives SET priority=COALESCE(${(priority as number) ?? null},priority),
      risks=COALESCE(${(risks as string) ?? null},risks) WHERE id=${id}`;
    await note(tx, who, id, "assessment", { priority, risks });
  } else if (verb === "update") {
    const next = body["nextAction"];
    if (typeof next !== "string" || next.length > OBJECTIVE_LIMITS.text)
      return json("invalid_request", 400);
    await tx`UPDATE objectives SET next_action=${next.trim()} WHERE id=${id}`;
    await note(tx, who, id, "next_action", { text: next.trim() });
  } else {
    if (verb === "complete" && !canComplete(criteria)) return json("criteria_unmet", 409);
    const status = verb === "complete" ? "completed" : "abandoned";
    await tx`UPDATE objectives SET status=${status} WHERE id=${id}`;
    await note(tx, who, id, status);
  }
  await tx`UPDATE objectives SET updated_at=now() WHERE id=${id}`;
  return json("saved", 200, { id });
}

export async function objectives(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
  call: Complete = complete,
): Promise<Response | null> {
  if (!path.startsWith("/v1/objectives")) return null;
  let body: Record<string, unknown> = {};
  if (req.method === "POST") {
    const raw: unknown = await req.json().catch(() => null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return json("invalid_request", 400);
    body = raw as Record<string, unknown>;
  } else if (req.method !== "GET") return json("method_not_allowed", 405);
  const checking = req.method === "POST" ? ROUTE.exec(path) : null;
  if (checking?.[2] === "verify") {
    // The model call takes its own workspace lock, so it cannot run inside this one.
    const w = await scoped(db, who, (tx) => lockWorkspace(tx, who));
    if (!w || !canExecuteStudio(w)) return json("not_authorized", 403);
    return verifyObjective(db, who, w.tier!, checking[1]!, call);
  }
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w) return json("not_authorized", 403);
    if (req.method === "GET")
      return path === "/v1/objectives" ? overview(tx) : json("not_found", 404);
    const match = ROUTE.exec(path);
    // Giving up is always allowed; everything else needs an active, unpaused plan.
    if (match?.[2] !== "abandon" && !canExecuteStudio(w)) return json("not_authorized", 403);
    if (path === "/v1/objectives") return create(tx, who, body);
    return match ? command(tx, who, match[1]!, match[2]!, body) : json("not_found", 404);
  });
}
