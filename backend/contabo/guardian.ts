import type { SQL } from "bun";
import type { OperationIdentity } from "./operations";
import { scoped } from "./gateway";

export type SessionIdentity = OperationIdentity & { session_id: string };
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** Revocation and push removal occur in one transaction. The API never exposes session hashes. */
export async function revokeSessions(db: SQL, who: SessionIdentity, target: string | "others") {
  return scoped(db, who, async (tx) => {
    await tx`SELECT id FROM customers WHERE id=${who.customer_id} FOR UPDATE`;
    const [current] =
      await tx`SELECT id FROM sessions WHERE customer_id=${who.customer_id} AND id=${who.session_id} AND revoked_at IS NULL AND expires_at>now()`;
    if (!current) return null;
    const rows =
      await tx`UPDATE sessions SET revoked_at=now() WHERE customer_id=${who.customer_id}
       AND revoked_at IS NULL AND (${target}='others' AND id<>${who.session_id} OR id::text=${target}) RETURNING id`;
    for (const { id } of rows) {
      await tx`DELETE FROM push_subscriptions WHERE session_id=${id}`;
    }
    if (rows.length)
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind) VALUES(${who.customer_id},${who.workspace_id},'sessions_revoked')`;
    return rows.length;
  });
}

export async function guardian(
  db: SQL,
  req: Request,
  who: SessionIdentity,
  path: string,
): Promise<Response | null> {
  if (path === "/v1/guardian/sessions" && req.method === "GET") {
    const rows =
      await db`SELECT id,created_at,expires_at,id=${who.session_id} AS current FROM sessions
       WHERE customer_id=${who.customer_id} AND revoked_at IS NULL AND expires_at>now()
       ORDER BY created_at DESC LIMIT 100`;
    return json("ok", 200, { sessions: rows });
  }
  if (path === "/v1/guardian/sessions/revoke" && req.method === "POST") {
    const { id } = await req.json();
    if (id !== "others" && !uuid(id)) return json("invalid_session", 400);
    if (id === who.session_id) return json("use_sign_out", 400);
    const result = await revokeSessions(db, who, id);
    if (result === null) return json("authentication_required", 401);
    if (id !== "others" && !result) return json("not_found", 404);
    return json("ok", 200, { revoked: result });
  }
  return null;
}
