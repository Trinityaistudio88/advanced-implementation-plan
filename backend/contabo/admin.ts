/** The owner's key desk in the app. Needs both a listed, signed-in address and the admin passphrase. */
import type { SQL } from "bun";
import { welcomeMessage } from "../../src/domain/access-key";
import type { Tier } from "../../src/domain/types";
import type { accessKeys } from "./access-keys";
import { sameSecret } from "./request-guard";

export const ADMIN_PASSPHRASE_MIN = 16;
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60_000;

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const asTier = (v: unknown): Tier | null =>
  v === "essential" || v === "pro" || v === "omni" ? v : null;

export function keyAdmin(options: {
  db: SQL;
  keys: ReturnType<typeof accessKeys>;
  /** Comma-separated addresses allowed to open the desk. */
  emails: string;
  passphrase: string;
  appUrl: string;
  now?: () => number;
}) {
  const { db, keys, passphrase, appUrl, now = Date.now } = options;
  const allowed = options.emails
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const enabled = allowed.length > 0 && passphrase.length >= ADMIN_PASSPHRASE_MIN;
  const wrong = new Map<string, { n: number; since: number }>();

  async function list(search: string) {
    const rows = await db`SELECT c.email,
        effective_workspace_tier(w.tier,w.license_expires_at) AS tier,
        EXISTS(SELECT 1 FROM checkout_orders o WHERE o.workspace_id=w.id AND o.state='paid')
          OR EXISTS(SELECT 1 FROM recurring_licenses r WHERE r.workspace_id=w.id) AS paid,
        (a.workspace_id IS NOT NULL AND a.revoked_at IS NULL) AS "hasKey",
        a.last_used_at AS "lastUsed",
        (SELECT count(*)::int FROM sessions s WHERE s.customer_id=c.id
          AND s.key_signed_in_at IS NOT NULL AND s.revoked_at IS NULL AND s.expires_at>now()) AS devices
      FROM workspaces w JOIN customers c ON c.id=w.customer_id
      LEFT JOIN access_keys a ON a.workspace_id=w.id
      WHERE effective_workspace_tier(w.tier,w.license_expires_at) IS NOT NULL
        AND position(${search} in c.email)>0
      ORDER BY c.email LIMIT 100`;
    return json("ok", 200, { customers: [...rows] });
  }

  /** Who saw or mailed a key is recorded, like every other change to access. */
  async function note(email: string, kind: string) {
    await db`INSERT INTO audit_events(customer_id,workspace_id,kind)
      SELECT c.id,w.id,${kind} FROM customers c JOIN workspaces w ON w.customer_id=c.id
      WHERE c.email=${email}`;
  }

  async function reveal(email: string, issued?: { key: string; tier: string } | null) {
    const found = issued ?? (await keys.issue(email));
    if (!found) return json("no_active_plan", 409);
    await note(email, "access_key_shown_to_operator");
    const message = appUrl.startsWith("https://")
      ? welcomeMessage(found.tier as Tier, found.key, appUrl)
      : found.key;
    return json("ok", 200, { email, key: found.key, tier: found.tier, message });
  }

  return async function handle(
    req: Request,
    who: { email: string },
    path: string,
  ): Promise<Response | null> {
    if (path !== "/v1/admin") return null;
    // Anyone who is not a listed operator learns nothing, not even that the desk exists.
    if (!enabled || !allowed.includes(who.email) || req.method !== "POST")
      return json("not_found", 404);
    const input = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const tries = wrong.get(who.email);
    if (tries && now() - tries.since >= LOCK_MS) wrong.delete(who.email);
    if ((wrong.get(who.email)?.n ?? 0) >= LOCK_AFTER) return json("too_many_attempts", 429);
    if (typeof input["passphrase"] !== "string" || !sameSecret(input["passphrase"], passphrase)) {
      const current = wrong.get(who.email) ?? { n: 0, since: now() };
      wrong.set(who.email, { n: current.n + 1, since: current.since });
      return json("wrong_passphrase", 403);
    }
    wrong.delete(who.email);
    if (!keys.enabled) return json("keys_not_configured", 503);
    const action = input["action"];
    if (action === "list")
      return list(
        String(input["search"] ?? "")
          .trim()
          .toLowerCase()
          .slice(0, 254),
      );
    const email = typeof input["email"] === "string" ? input["email"].trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return json("invalid_email", 400);
    const tier = asTier(input["tier"]);
    if (action === "create" && tier) {
      const { result, issued } = await keys.sell(email, tier);
      return issued ? reveal(email, issued) : json(result, 409);
    }
    if (action === "upgrade" && tier) {
      const result = await keys.manage(email, tier);
      return result === "upgraded" ? reveal(email) : json(result, 409);
    }
    if (action === "end") {
      const result = await keys.manage(email, null);
      return result === "ended" ? json("ok") : json(result, 409);
    }
    if (action === "show") return reveal(email);
    if (action === "revoke") return (await keys.revoke(email)) ? json("ok") : json("no_key", 409);
    if (action === "send") {
      const result = await keys.deliver(email);
      if (result !== "sent") return json(result, 409);
      await note(email, "access_key_sent_by_operator");
      return json("ok");
    }
    return json("invalid_request", 400);
  };
}
