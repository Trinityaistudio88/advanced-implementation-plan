/** Sign-in links: who may be mailed one, and how often. */
import type { SQL } from "bun";
import { hashActivationToken } from "../../src/server/activation.server";

/** Links one address may hold at a time. */
const PER_ADDRESS = 3;

export function loginLinks(options: {
  db: SQL;
  url: string;
  secret: string;
  /** Ceiling on links per hour to addresses that have no account. */
  strangersPerHour: number;
  send?: typeof fetch;
}) {
  const { db, url, secret, strangersPerHour, send = fetch } = options;
  const configured = () => url.startsWith("https://") && !!secret;

  /** `open` marks a request anyone on the internet can make. Such requests to unknown addresses
   * share one ceiling, so they cannot run up the mail bill; existing customers are never counted
   * against it. A suppressed request answers like a sent one and reveals nothing. */
  async function invite(email: string, open = false) {
    if (!configured()) return "not_configured" as const;
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const hash = await hashActivationToken(token);
    const allowed = await db.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${email}))`;
      const [mine] = await tx`SELECT count(*)::int AS n FROM login_tokens
        WHERE email=${email} AND expires_at>now()-interval '15 minutes'`;
      if (mine.n >= PER_ADDRESS) return false;
      if (open && !(await tx`SELECT 1 FROM customers WHERE email=${email}`).length) {
        await tx`SELECT pg_advisory_xact_lock(hashtext('login:strangers'))`;
        // A link lives 15 minutes, so one made within the hour expires less than 45 minutes ago.
        const [all] = await tx`SELECT count(*)::int AS n FROM login_tokens t
          WHERE t.expires_at>now()-interval '45 minutes'
          AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.email=t.email)`;
        if (all.n >= strangersPerHour) return false;
      }
      await tx`INSERT INTO login_tokens(hash,email,expires_at) VALUES(${hash},${email},now()+interval '15 minutes')`;
      return true;
    });
    // Purchase delivery needs to distinguish rate limiting from an accepted email.
    // Public sign-in retains the indistinguishable response to protect address privacy.
    if (!allowed && !open) return "suppressed" as const;
    if (allowed) {
      const r = await send(url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + secret },
        body: JSON.stringify({ email, token, expiresInMinutes: 15, product: "TRINITY-ONE" }),
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) return "unavailable" as const;
    }
    return "sent" as const;
  }
  return { configured, invite };
}
