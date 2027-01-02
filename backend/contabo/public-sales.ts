/** Buying without an account: the offer page sends an address and a plan, Stripe takes the money. */
import type { SQL } from "bun";
import type { Buyer } from "./commerce";

const HOUR = 3_600_000;
/** Ceilings that stop a script from filling the database or the processor with empty checkouts. */
const PER_ADDRESS = 5;
const EVERYONE = 200;

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

export function publicSales(options: {
  db: SQL;
  checkout: (
    who: Buyer,
    body: unknown,
    pages: { success: string; cancel: string },
  ) => Promise<Response>;
  /** True only when a buyer who pays will also receive their key. */
  open: boolean;
  live: boolean;
  now?: () => number;
}) {
  const { db, checkout, open, live, now = Date.now } = options;
  let recent: { at: number; email: string }[] = [];

  const status = () => json("ok", 200, { open, live });

  async function buy(req: Request): Promise<Response> {
    if (!open) return json("sales_closed", 503);
    const input = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const email = typeof input?.["email"] === "string" ? input["email"].trim().toLowerCase() : "";
    const tier = input?.["tier"];
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return json("invalid_email", 400);
    if (tier !== "essential" && tier !== "pro" && tier !== "omni")
      return json("invalid_order", 400);
    recent = recent.filter((r) => now() - r.at < HOUR);
    if (recent.length >= EVERYONE || recent.filter((r) => r.email === email).length >= PER_ADDRESS)
      return json("too_many_attempts", 429);
    recent.push({ at: now(), email });
    const who = await db.begin(async (tx) => {
      const [c] = await tx`INSERT INTO customers(email) VALUES(${email})
        ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id`;
      await tx`INSERT INTO workspaces(customer_id) VALUES(${c.id}) ON CONFLICT(customer_id) DO NOTHING`;
      const [w] = await tx`SELECT id,effective_workspace_tier(tier,license_expires_at) AS tier
        FROM workspaces WHERE customer_id=${c.id}`;
      // An owner upgrades while signed in, so a stranger can neither read nor change their plan.
      return w.tier ? null : { customer_id: c.id, workspace_id: w.id, email };
    });
    if (!who) return json("sign_in_to_upgrade", 409);
    return checkout(who, { targetTier: tier }, { success: "/offer?paid=1", cancel: "/offer" });
  }

  return { status, buy };
}
