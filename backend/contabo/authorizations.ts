import type { SQL } from "bun";
import { usesConnection, type ActionInput, type ToolId } from "../../src/domain/actions/registry";
import type { OperationIdentity } from "./operations";

/** Standing authorizations: the owner pre-approves what they were actually shown, for a limited
 * number of uses and days. A read on a connected app may be allowed for any arguments; anything
 * that changes the outside world is allowed only with exactly the same values, so content picked
 * up by an automation can never widen it. Destructive actions are never covered. */
export const AUTHORIZATION_LIMITS = { uses: 100, days: 30, active: 50 };
const MAX_RISK = 3;

interface Shown {
  tool: string;
  input: unknown;
  digest: string;
  risk: number;
}

/** `definition` is the connected tool's hash, so a redefined tool no longer matches. */
function scopes(a: Shown, definition: string) {
  const exact = "digest:" + a.digest;
  if (a.risk > 1 || !usesConnection(a.tool as ToolId)) return { exact, broad: null };
  const call = a.input as Extract<ActionInput, { connectionId: string }>;
  return { exact, broad: `operation:${call.connectionId}:${call.tool}:${definition}` };
}

/** Spends one use, or returns false. The workspace row is already locked by the caller. */
export async function authorized(tx: SQL, action: Shown, definition: string) {
  if (action.risk > MAX_RISK) return false;
  const { exact, broad } = scopes(action, definition);
  const [row] = await tx`UPDATE action_authorizations SET used=used+1
    WHERE id=(SELECT id FROM action_authorizations WHERE scope IN (${exact},${broad ?? exact})
      AND revoked_at IS NULL AND expires_at>now() AND used<max_uses
      ORDER BY expires_at LIMIT 1 FOR UPDATE) RETURNING id`;
  return !!row;
}

export async function grant(
  tx: SQL,
  who: OperationIdentity,
  action: Shown,
  definition: string,
  uses: unknown,
  days: unknown,
) {
  const whole = (v: unknown, max: number) =>
    Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max;
  if (!whole(uses, AUTHORIZATION_LIMITS.uses) || !whole(days, AUTHORIZATION_LIMITS.days))
    return { code: "invalid_authorization", status: 400 };
  if (action.risk > MAX_RISK) return { code: "always_needs_approval", status: 409 };
  const [open] = await tx`SELECT count(*)::int AS n FROM action_authorizations
    WHERE revoked_at IS NULL AND expires_at>now() AND used<max_uses`;
  if (open.n >= AUTHORIZATION_LIMITS.active) return { code: "authorization_limit", status: 409 };
  const { exact, broad } = scopes(action, definition);
  const [row] = await tx`INSERT INTO action_authorizations(customer_id,workspace_id,tool,summary,
      scope,max_uses,expires_at) VALUES(${who.customer_id},${who.workspace_id},${action.tool},
      ${JSON.stringify(action.input).slice(0, 500)},${broad ?? exact},${uses as number},
      now()+make_interval(days=>${days as number})) RETURNING id`;
  return { code: "authorized", status: 201, id: row.id as string };
}

export const listAuthorizations = (tx: SQL) =>
  tx`SELECT id,tool,summary,scope LIKE 'operation:%' AS any_arguments,max_uses,used,expires_at
    FROM action_authorizations WHERE revoked_at IS NULL AND expires_at>now() AND used<max_uses
    ORDER BY created_at DESC`;

/** One revocation, or all of them for the emergency stop. */
export const revoke = (tx: SQL, id: string | null) =>
  tx`UPDATE action_authorizations SET revoked_at=now()
    WHERE revoked_at IS NULL AND (${id}::uuid IS NULL OR id=${id}::uuid) RETURNING id`;
