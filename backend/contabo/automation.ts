import { ESSENTIAL_ROUTINE_LIMIT, hasFeature } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import { personalBrief, briefNotification } from "./personal-brief";
import type { SQL } from "bun";
import { parseInbox } from "../../src/domain/quiet-hours";
import { heldSince, inboxPreferences, saveInboxPreferences, sendDigest } from "./inbox-preferences";
import type { OperationIdentity } from "./operations";
import { pushState, subscribe, unsubscribe } from "./push";
import { pushConfig } from "./web-push";
import { applyRetention, raiseWarnings } from "./warnings";
import { startDeadlineRuns } from "./deadline-triggers";
import { mailer } from "./escalation";
import { canExecuteStudio } from "./studio-policy";

const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json({ code, ...extra }, { status, headers: { "cache-control": "no-store" } });
const enabled = (tier: string) => tier === "pro" || tier === "omni";
/** Essential has a few personal routines; business ones and larger numbers start at Pro. */
const unlimited = (tier: string) => hasFeature(tier as Tier, "routines.advanced");

export async function automation(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
): Promise<Response | null> {
  if (!path.startsWith("/v1/automation")) return null;
  const input = req.method === "POST" ? await req.json().catch(() => null) : {};
  return db.begin(async (tx) => {
    const [w] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
    if (!w?.tier || w.paused) return json("not_authorized", 403);
    await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
    if (
      ["/v1/automation/inbox", "/v1/automation/inbox/count", "/v1/automation/activity"].includes(
        path,
      ) &&
      req.method === "GET"
    ) {
      const scope = new URL(req.url).searchParams.get("scope");
      if (scope !== "personal" && scope !== "business") return json("invalid_scope", 400);
      if (scope === "business" && !enabled(w.tier)) return json("upgrade_required", 403);
      if (path === "/v1/automation/activity") {
        const plans = await tx`SELECT id,title,status,created_at FROM operation_plans
          WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND scope=${scope}
          ORDER BY created_at DESC LIMIT 100`;
        const completed = await tx`SELECT id,title,completed_at FROM operation_items
          WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND scope=${scope}
          AND completed_at IS NOT NULL ORDER BY completed_at DESC LIMIT 100`;
        const runs = await tx`SELECT r.id,r.executed_at,s.title FROM automation_runs r
          JOIN automation_schedules s ON s.id=r.schedule_id AND s.customer_id=r.customer_id AND s.workspace_id=r.workspace_id
          WHERE r.customer_id=${who.customer_id} AND r.workspace_id=${who.workspace_id} AND s.scope=${scope}
          ORDER BY r.executed_at DESC LIMIT 100`;
        return json("ok", 200, { plans, completed, runs });
      }
      const quiet = await heldSince(tx);
      const cutoff = (quiet ?? new Date("9999-01-01")).toISOString();
      const [counts] =
        await tx`SELECT count(*) FILTER (WHERE read_at IS NULL AND created_at<${cutoff})::int AS unread,
        count(*) FILTER (WHERE read_at IS NULL AND created_at>=${cutoff})::int AS held
        FROM workspace_notifications WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND scope=${scope}`;
      if (path === "/v1/automation/inbox/count") return json("ok", 200, { unread: counts.unread });
      const notifications =
        await tx`SELECT id,scope,title,body,created_at,read_at FROM workspace_notifications
        WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND scope=${scope} AND created_at<${cutoff}
        ORDER BY created_at DESC,id DESC LIMIT 100`;
      return json("ok", 200, {
        notifications,
        unread: counts.unread,
        held: counts.held,
        preferences: await inboxPreferences(tx),
        emailAvailable: !!mailer(),
        push: await pushState(tx, pushConfig()),
      });
    }
    if (
      (path === "/v1/automation/inbox/read" || path === "/v1/automation/inbox/read-all") &&
      req.method === "POST"
    ) {
      if (!input || typeof input !== "object" || Array.isArray(input))
        return json("invalid_request", 400);
      const { scope, id } = input;
      if (scope !== "personal" && scope !== "business") return json("invalid_scope", 400);
      if (scope === "business" && !enabled(w.tier)) return json("upgrade_required", 403);
      const cutoff = ((await heldSince(tx)) ?? new Date("9999-01-01")).toISOString();
      if (path.endsWith("/read-all")) {
        const rows = await tx`UPDATE workspace_notifications SET read_at=now()
          WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND scope=${scope}
          AND read_at IS NULL AND created_at<${cutoff} RETURNING id`;
        return json("read", 200, { marked: rows.length });
      }
      if (!uuid(id)) return json("invalid_id", 400);
      const [row] = await tx`UPDATE workspace_notifications SET read_at=COALESCE(read_at,now())
        WHERE id=${id} AND customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND scope=${scope}
        AND created_at<${cutoff} RETURNING id`;
      return row ? json("read", 200, { marked: 1 }) : json("not_found", 404);
    }
    if (path === "/v1/automation" && req.method === "GET") {
      const scope = new URL(req.url).searchParams.get("scope") ?? "all";
      if (!["all", "personal", "business"].includes(scope)) return json("invalid_scope", 400);
      if (scope === "business" && !enabled(w.tier)) return json("upgrade_required", 403);
      const schedules =
        await tx`SELECT id,scope,template,title,cadence_hours,next_at,enabled FROM automation_schedules WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND (${scope}='all' OR scope=${scope}) AND (scope='personal' OR ${enabled(w.tier)}) ORDER BY created_at DESC LIMIT 50`;
      const quiet = await heldSince(tx);
      const notifications =
        await tx`SELECT id,scope,title,body,created_at,read_at FROM workspace_notifications WHERE (${scope}='all' OR scope=${scope}) AND (scope='personal' OR ${enabled(w.tier)}) AND created_at<${(quiet ?? new Date("9999-01-01")).toISOString()} ORDER BY created_at DESC LIMIT 100`;
      const [held] = quiet
        ? await tx`SELECT count(*)::int AS n FROM workspace_notifications WHERE (${scope}='all' OR scope=${scope}) AND (scope='personal' OR ${enabled(w.tier)}) AND created_at>=${quiet.toISOString()}`
        : [{ n: 0 }];
      const runs =
        await tx`SELECT r.id,r.scheduled_at,r.executed_at,r.outcome,s.title FROM automation_runs r JOIN automation_schedules s ON s.id=r.schedule_id WHERE (${scope}='all' OR s.scope=${scope}) AND (s.scope='personal' OR ${enabled(w.tier)}) ORDER BY executed_at DESC LIMIT 50`;
      return json("ok", 200, {
        schedules,
        notifications,
        runs,
        canSchedule: true,
        scopedInbox: true,
        preferences: await inboxPreferences(tx),
        emailAvailable: !!mailer(),
        held: held.n,
        push: await pushState(tx, pushConfig()),
      });
    }
    if (req.method !== "POST" || !input || typeof input !== "object")
      return json("invalid_request", 400);
    if (path === "/v1/automation/read") {
      if (!uuid(input.id)) return json("invalid_id", 400);
      const [n] =
        await tx`UPDATE workspace_notifications SET read_at=COALESCE(read_at,now()) WHERE id=${input.id} AND (scope='personal' OR ${enabled(w.tier)}) RETURNING id`;
      return n ? json("read") : json("not_found", 404);
    }
    if (path === "/v1/automation/preferences") {
      const preferences = parseInbox(input);
      if (!preferences) return json("invalid_preferences", 400);
      await saveInboxPreferences(tx, who, preferences);
      return json("saved");
    }
    if (path === "/v1/automation/push/subscribe") {
      const result = await subscribe(tx, who, pushConfig(), input);
      return json(result.code, result.status);
    }
    if (path === "/v1/automation/push/unsubscribe") {
      const result = await unsubscribe(tx, input.endpoint);
      return json(result.code, result.status);
    }
    if (path === "/v1/automation/create") {
      const { requestId, scope, template, title, cadenceHours, startAt, approved } = input;
      const start = typeof startAt === "string" ? Date.parse(startAt) : NaN;
      if (
        approved !== true ||
        !uuid(requestId) ||
        !["personal", "business"].includes(scope) ||
        !["daily_brief", "deadline_review"].includes(template) ||
        typeof title !== "string" ||
        !title.trim() ||
        title.length > 160 ||
        ![24, 168].includes(cadenceHours) ||
        !Number.isFinite(start) ||
        start < Date.now() - 60000 ||
        start > Date.now() + 366 * 86400000
      )
        return json("invalid_schedule", 400);
      if (scope === "business" && !enabled(w.tier)) return json("upgrade_required", 403);
      if (input.uniquePersonalBrief === true) {
        if (scope !== "personal" || template !== "daily_brief" || cadenceHours !== 24)
          return json("invalid_schedule", 400);
        const [existing] =
          await tx`SELECT id FROM automation_schedules WHERE scope='personal' AND template='daily_brief' AND cadence_hours=24 AND enabled LIMIT 1`;
        if (existing) return json("already_scheduled", 409);
      }
      const [count] = await tx`SELECT count(*)::int n FROM automation_schedules WHERE enabled`;
      if (!unlimited(w.tier) && count.n >= ESSENTIAL_ROUTINE_LIMIT)
        return json("upgrade_required", 403);
      if (count.n >= 25) return json("schedule_limit", 409);
      const [s] =
        await tx`INSERT INTO automation_schedules(customer_id,workspace_id,request_id,scope,template,title,cadence_hours,next_at) VALUES(${who.customer_id},${who.workspace_id},${requestId},${scope},${template},${title.trim()},${cadenceHours},${new Date(start).toISOString()}) ON CONFLICT(workspace_id,request_id) DO NOTHING RETURNING id`;
      return s ? json("scheduled", 201, { id: s.id }) : json("duplicate_request", 409);
    }
    if (path === "/v1/automation/cancel") {
      if (!uuid(input.id)) return json("invalid_id", 400);
      const [s] =
        await tx`UPDATE automation_schedules SET enabled=false WHERE id=${input.id} RETURNING id`;
      return s ? json("cancelled") : json("not_found", 404);
    }
    return json("not_found", 404);
  });
}

/** All side effects stay inside one DB transaction. A crashed worker rolls back and can retry;
 * no external network action or AI spending is possible from these two approved templates. */
export async function processWorkspace(db: SQL, who: OperationIdentity, at = new Date()) {
  const now = at.toISOString();
  return db.begin(async (tx) => {
    const [w] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE SKIP LOCKED`;
    if (!w?.tier || w.paused) return { runs: 0, notices: 0 };
    await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
    // Approved reminders are dispatched once to the authenticated in-app inbox.
    const reminders =
      await tx`SELECT id,title,scope FROM operation_items i WHERE kind='reminder' AND completed_at IS NULL AND due_at<=${now} AND (scope='personal' OR ${enabled(w.tier)}) AND NOT EXISTS(SELECT 1 FROM workspace_notifications n WHERE n.source_key='reminder:'||i.id::text) ORDER BY due_at LIMIT 50`;
    let notices = 0,
      runs = 0;
    for (const r of reminders) {
      const [n] =
        await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body) VALUES(${who.customer_id},${who.workspace_id},${r.scope},${"reminder:" + r.id},${r.title},'Approved reminder is due.') ON CONFLICT(workspace_id,source_key) DO NOTHING RETURNING id`;
      if (n) notices++;
    }
    notices += await sendDigest(tx, who, at);
    notices += await raiseWarnings(tx, who, at, enabled(w.tier));
    await applyRetention(tx, at);
    if (canExecuteStudio(w)) await startDeadlineRuns(tx, who, at);
    // After a downgrade only the oldest personal routines the plan allows keep running.
    const schedules =
      await tx`SELECT * FROM automation_schedules WHERE enabled AND next_at<=${now} AND (${unlimited(w.tier)} OR id IN (SELECT id FROM automation_schedules WHERE enabled AND scope='personal' ORDER BY created_at,id LIMIT ${ESSENTIAL_ROUTINE_LIMIT})) ORDER BY next_at LIMIT 25 FOR UPDATE`;
    for (const s of schedules) {
      const items =
        await tx`SELECT id,title,due_at FROM operation_items WHERE scope=${s.scope} AND completed_at IS NULL AND (${s.template}='daily_brief' OR due_at<=${now}) ORDER BY due_at NULLS LAST,created_at LIMIT 10`;
      const brief =
        s.scope === "personal" && s.template === "daily_brief" ? await personalBrief(tx, at) : null;
      const summary = brief
        ? briefNotification(brief)
        : items.length
          ? items.map((i: { title: string }) => i.title).join("\n")
          : "No matching open tasks.";
      const scheduled = new Date(s.next_at).toISOString();
      const [r] =
        await tx`INSERT INTO automation_runs(customer_id,workspace_id,schedule_id,scheduled_at,outcome) VALUES(${who.customer_id},${who.workspace_id},${s.id},${scheduled},${JSON.stringify({ itemCount: brief ? brief.focus.length : items.length, template: s.template })}::text::jsonb) ON CONFLICT(schedule_id,scheduled_at) DO NOTHING RETURNING id`;
      if (r) {
        await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body) VALUES(${who.customer_id},${who.workspace_id},${s.scope},${"routine:" + r.id},${s.title},${summary}) ON CONFLICT(workspace_id,source_key) DO NOTHING`;
        runs++;
        notices++;
      }
      // Coalesce missed occurrences instead of flooding the inbox after downtime.
      const period = s.cadence_hours * 3600000;
      const next = new Date(
        Date.parse(scheduled) +
          (Math.floor((at.getTime() - Date.parse(scheduled)) / period) + 1) * period,
      ).toISOString();
      await tx`UPDATE automation_schedules SET next_at=${next} WHERE id=${s.id}`;
    }
    return { runs, notices };
  });
}
