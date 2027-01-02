/** Lets the owner's own assistant server reach one workspace, for chat and status only.
 * Meant for a private copy of this engine. Off unless both settings are present. */
import type { SQL } from "bun";
import { sameSecret } from "./request-guard";

/** Nothing here can change settings, sign-in, billing, connections or approvals. */
const ROUTES = new Set([
  "GET /v1/me",
  "GET /v1/intelligence",
  "GET /v1/conversations",
  "POST /v1/conversations/send",
  "DELETE /v1/conversations",
]);

export function ownerLink(options: { db: SQL; token: string; email: string }) {
  const { db, token } = options;
  const email = options.email.trim().toLowerCase();
  // 32 random bytes in hex, so a short or hand-typed secret can never open it.
  const enabled = /^[a-f0-9]{64}$/.test(token) && !!email;

  /** null means this request does not carry the link and is handled like any other. */
  return async function link(req: Request, path: string) {
    if (!enabled || !sameSecret(req.headers.get("authorization") ?? "", "Bearer " + token))
      return null;
    if (!ROUTES.has(req.method + " " + path)) return { denied: "owner_link_denied" as const };
    const [who] =
      await db`SELECT c.id AS customer_id,c.email,w.id AS workspace_id,effective_workspace_tier(w.tier,w.license_expires_at) AS tier,w.packs,w.paused
      FROM customers c JOIN workspaces w ON w.customer_id=c.id WHERE c.email=${email}`;
    return who ? { who } : { denied: "owner_link_no_account" as const };
  };
}
