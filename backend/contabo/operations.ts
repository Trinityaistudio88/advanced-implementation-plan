import type { SQL } from "bun";
import { parseOperationUpdate } from "../../src/domain/live-operations";
export type OperationIdentity = { customer_id: string; workspace_id: string; session_id?: string };
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
export async function operations(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
): Promise<Response | null> {
  if (!path.startsWith("/v1/operations")) return null;
  const input = req.method === "POST" ? await req.json().catch(() => null) : {};
  return db.begin(async (tx) => {
    // Re-check license and pause under the same lock as every mutation.
    const [workspace] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE customer_id=${who.customer_id} AND id=${who.workspace_id} FOR UPDATE`;
    if (!workspace?.tier || workspace.paused) return json("not_authorized", 403);
    await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
    if (path === "/v1/operations" && req.method === "GET") {
      const scope = new URL(req.url).searchParams.get("scope") ?? "all";
      if (!["all", "personal", "business"].includes(scope)) return json("invalid_scope", 400);
      if (scope === "business" && workspace.tier === "essential")
        return json("upgrade_required", 403);
      const plans =
        await tx`SELECT id,scope,kind,specialist,title,status,due_at,created_at FROM operation_plans WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND (${scope}='all' OR scope=${scope}) AND (scope='personal' OR ${workspace.tier}<>'essential') ORDER BY created_at DESC LIMIT 100`;
      const items =
        await tx`SELECT id,plan_id,scope,kind,title,due_at,completed_at,created_at FROM operation_items WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND (${scope}='all' OR scope=${scope}) AND (scope='personal' OR ${workspace.tier}<>'essential') ORDER BY created_at DESC LIMIT 100`;
      const due =
        await tx`SELECT id,title,scope,due_at FROM operation_items WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND (${scope}='all' OR scope=${scope}) AND completed_at IS NULL AND due_at<=now() AND (scope='personal' OR ${workspace.tier}<>'essential') ORDER BY due_at LIMIT 20`;
      return json("ok", 200, { plans, items, due });
    }
    if (req.method !== "POST" || !input || typeof input !== "object")
      return json("invalid_request", 400);
    if (path === "/v1/operations/plan") {
      const { requestId, command, scope, dueAt } = input;
      if (
        !uuid(requestId) ||
        typeof command !== "string" ||
        command.length > 400 ||
        !["personal", "business"].includes(scope)
      )
        return json("invalid_plan", 400);
      if (scope === "business" && workspace.tier === "essential")
        return json("upgrade_required", 403);
      // Deliberately bounded intent language; never turns arbitrary model output into executable tools.
      const match = /^(?:create (?:a )?|add (?:a )?|new )?(task|goal|reminder)\s*:\s*(.+)$/i.exec(
        command.trim(),
      );
      if (!match) return json("unsupported_command", 422);
      const kind = match[1]!.toLowerCase(),
        title = match[2]!.trim();
      if (!title) return json("invalid_title", 400);
      const due =
        typeof dueAt === "string" && Number.isFinite(Date.parse(dueAt))
          ? new Date(dueAt).toISOString()
          : null;
      if ((dueAt != null && !due) || (kind === "reminder" && !due))
        return json("invalid_due_date", 400);
      const specialist =
        kind === "reminder" ? "scheduler" : scope === "business" ? "business" : "life";
      const [plan] =
        await tx`INSERT INTO operation_plans(customer_id,workspace_id,request_id,scope,kind,title,specialist,due_at)
      VALUES(${who.customer_id},${who.workspace_id},${requestId},${scope},${kind},${title},${specialist},${due})
      ON CONFLICT(workspace_id,request_id) DO NOTHING RETURNING id,status`;
      if (!plan) return json("duplicate_request", 409);
      return json("awaiting_approval", 201, { plan });
    }
    if (path === "/v1/operations/decision") {
      const { id, approve } = input;
      if (!uuid(id) || typeof approve !== "boolean") return json("invalid_decision", 400);
      const [plan] = await tx`SELECT * FROM operation_plans WHERE id=${id} FOR UPDATE`;
      if (!plan) return json("not_found", 404);
      if (plan.scope === "business" && workspace.tier === "essential")
        return json("upgrade_required", 403);
      if (plan.status !== "pending") return json("already_decided", 409);
      if (!approve) {
        await tx`UPDATE operation_plans SET status='rejected' WHERE id=${id}`;
        return json("rejected");
      }
      const [item] =
        await tx`INSERT INTO operation_items(customer_id,workspace_id,plan_id,scope,kind,title,due_at)
     VALUES(${who.customer_id},${who.workspace_id},${id},${plan.scope},${plan.kind},${plan.title},${plan.due_at}) RETURNING id`;
      await tx`UPDATE operation_plans SET status='approved' WHERE id=${id}`;
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind) VALUES(${who.customer_id},${who.workspace_id},'operation_executed')`;
      return json("completed", 200, { itemId: item.id });
    }
    if (path === "/v1/operations/update") {
      const patch = parseOperationUpdate(input);
      if (!patch) return json("invalid_update", 400);
      if (patch.scope === "business" && workspace.tier === "essential")
        return json("upgrade_required", 403);
      const [current] =
        await tx`SELECT id,kind,title,due_at,completed_at FROM operation_items WHERE id=${patch.id} AND customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND scope=${patch.scope} FOR UPDATE`;
      if (!current) return json("not_found", 404);
      const dueAt = patch.dueAt === undefined ? current.due_at : patch.dueAt;
      if (current.kind === "reminder" && !dueAt) return json("invalid_due_date", 400);
      const completedAt =
        patch.completed === undefined
          ? current.completed_at
          : patch.completed
            ? (current.completed_at ?? new Date())
            : null;
      const [item] =
        await tx`UPDATE operation_items SET title=${patch.title ?? current.title},due_at=${dueAt},completed_at=${completedAt}
        WHERE id=${patch.id} AND customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND scope=${patch.scope}
        RETURNING id,scope,kind,title,due_at,completed_at`;
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind) VALUES(${who.customer_id},${who.workspace_id},'operation_updated')`;
      return json("ok", 200, { item });
    }
    if (path === "/v1/operations/complete") {
      if (!uuid(input.id)) return json("invalid_id", 400);
      const [item] =
        await tx`UPDATE operation_items SET completed_at=now() WHERE id=${input.id} AND completed_at IS NULL AND (scope='personal' OR ${workspace.tier}<>'essential') RETURNING id`;
      return item ? json("completed") : json("not_found_or_completed", 404);
    }
    if (path === "/v1/operations/feedback") {
      const { planId, rating, note = "" } = input;
      if (
        !uuid(planId) ||
        !Number.isInteger(rating) ||
        rating < 1 ||
        rating > 5 ||
        typeof note !== "string" ||
        note.length > 1000
      )
        return json("invalid_feedback", 400);
      const [p] =
        await tx`SELECT id FROM operation_plans WHERE id=${planId} AND status='approved' AND (scope='personal' OR ${workspace.tier}<>'essential')`;
      if (!p) return json("not_found", 404);
      const [f] =
        await tx`INSERT INTO operation_feedback(customer_id,workspace_id,plan_id,rating,note) VALUES(${who.customer_id},${who.workspace_id},${planId},${rating},${note}) ON CONFLICT(workspace_id,plan_id) DO NOTHING RETURNING id`;
      return f ? json("recorded", 201) : json("already_recorded", 409);
    }
    return json("not_found", 404);
  });
}
