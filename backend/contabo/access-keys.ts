/** Access keys: who gets one, how a device uses it, and how it is withdrawn. */
import type { SQL } from "bun";
import { INCLUDED_TOKENS } from "../../src/domain/ai-tokens";
import { tierRank } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import { verifiedOrders } from "./orders";
import {
  ACCESS_KEY_ALPHABET,
  formatAccessKey,
  normalizeAccessKey,
} from "../../src/domain/access-key";
import { hashActivationToken } from "../../src/server/activation.server";

/** Phone, tablet and computer. A further device signs out the one that entered the key longest ago. */
export const KEY_DEVICE_LIMIT = 3;
export const KEY_SESSION_DAYS = 90;

/** Derived rather than random so a retried delivery carries the same key without storing it. */
async function derive(secret: string, workspaceId: string, generation: number) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(workspaceId + ":" + generation)),
  );
  // 32 symbols divide 256 evenly, so taking five bits of each byte adds no bias.
  return formatAccessKey(Array.from(mac.slice(0, 25), (b) => ACCESS_KEY_ALPHABET[b & 31]).join(""));
}

export function accessKeys(options: {
  db: SQL;
  secret: string;
  deliveryUrl: string;
  deliveryToken: string;
  appUrl: string;
  send?: typeof fetch;
}) {
  const { db, secret, deliveryUrl, deliveryToken, appUrl, send = fetch } = options;
  const enabled = secret.length >= 32;
  const deliverable =
    enabled &&
    deliveryUrl.startsWith("https://") &&
    !!deliveryToken &&
    appUrl.startsWith("https://");

  /** The current key of a paying customer, or null when the address has no active plan. */
  async function issue(email: string) {
    if (!enabled) return null;
    return db.begin(async (tx) => {
      const [w] = await tx`SELECT w.id,w.customer_id,
        effective_workspace_tier(w.tier,w.license_expires_at) AS tier
        FROM workspaces w JOIN customers c ON c.id=w.customer_id
        WHERE c.email=${email} FOR UPDATE OF w`;
      if (!w?.tier) return null;
      const [old] = await tx`SELECT generation FROM access_keys WHERE workspace_id=${w.id}`;
      const generation: number = old?.generation ?? 1;
      const key = await derive(secret, w.id, generation);
      const hash = await hashActivationToken(key);
      await tx`INSERT INTO access_keys(workspace_id,customer_id,hash,generation)
        VALUES(${w.id},${w.customer_id},${hash},${generation})
        ON CONFLICT(workspace_id) DO UPDATE SET hash=excluded.hash,revoked_at=NULL`;
      return { key, tier: w.tier as string };
    });
  }

  /** The operator gives a plan without a payment, for their own use or a tester.
   * An account that already has a plan is never changed. */
  async function grant(email: string, tier: Tier) {
    return db.begin(async (tx) => {
      const [c] = await tx`INSERT INTO customers(email) VALUES(${email})
        ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id`;
      await tx`INSERT INTO workspaces(customer_id) VALUES(${c.id}) ON CONFLICT(customer_id) DO NOTHING`;
      const [w] = await tx`SELECT id,effective_workspace_tier(tier,license_expires_at) AS tier
        FROM workspaces WHERE customer_id=${c.id} FOR UPDATE`;
      if (w.tier) return "already_has_plan" as const;
      // The workspace lock also serializes processor reconciliation. An expired
      // recurring lease is not a blank account and must never become indefinite.
      const who = { customer_id: c.id, workspace_id: w.id };
      await tx`SELECT set_config('trinity.customer_id',${c.id},true),
        set_config('trinity.workspace_id',${w.id},true)`;
      const [paid] = await tx`SELECT 1 FROM recurring_licenses WHERE workspace_id=${w.id}`;
      if (paid || (await verifiedOrders(tx, who)).length) return "paid_by_processor" as const;
      await tx`UPDATE workspaces SET tier=${tier},license_expires_at=NULL WHERE id=${w.id}`;
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind)
        VALUES(${c.id},${w.id},'access_granted_by_operator')`;
      return "granted" as const;
    });
  }

  /** A hand sale can be moved up or ended by the operator. An account with any processor
   * payment is refused, so a manual change never fights payment records. */
  async function manage(email: string, tier: Tier | null) {
    return db.begin(async (tx) => {
      const [w] = await tx`SELECT w.id,w.customer_id,w.tier FROM workspaces w
        JOIN customers c ON c.id=w.customer_id WHERE c.email=${email} FOR UPDATE OF w`;
      if (!w?.tier) return "no_active_plan" as const;
      const who = { customer_id: w.customer_id, workspace_id: w.id };
      await tx`SELECT set_config('trinity.customer_id',${w.customer_id},true),
        set_config('trinity.workspace_id',${w.id},true)`;
      const [paid] = await tx`SELECT 1 FROM recurring_licenses WHERE workspace_id=${w.id}`;
      if (paid || (await verifiedOrders(tx, who)).length) return "paid_by_processor" as const;
      if (tier && tierRank(tier) <= tierRank(w.tier as Tier)) return "not_higher" as const;
      await tx`UPDATE workspaces SET tier=${tier},license_expires_at=NULL WHERE id=${w.id}`;
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind)
        VALUES(${w.customer_id},${w.id},${tier ? "access_upgraded_by_operator" : "access_ended_by_operator"})`;
      return tier ? ("upgraded" as const) : ("ended" as const);
    });
  }

  /** A sale taken outside the checkout: create the plan and hand back its key. */
  async function sell(email: string, tier: Tier) {
    const result = await grant(email, tier);
    return { result, issued: result === "granted" ? await issue(email) : null };
  }

  /** Signs one device in. The same answer for an unknown, mistyped or withdrawn key. */
  async function redeem(input: unknown, sessionHash: string) {
    const key = normalizeAccessKey(input);
    if (!key) return "invalid_key" as const;
    const hash = await hashActivationToken(key);
    return db.begin(async (tx) => {
      // The row lock makes the device limit hold when several devices enter the key at once.
      const [k] = await tx`SELECT workspace_id,customer_id FROM access_keys
        WHERE hash=${hash} AND revoked_at IS NULL FOR UPDATE`;
      if (!k) return "invalid_key" as const;
      const [w] = await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier
        FROM workspaces WHERE id=${k.workspace_id}`;
      if (!w?.tier) return "access_inactive" as const;
      await tx`UPDATE sessions SET revoked_at=now() WHERE hash IN (
        SELECT hash FROM sessions WHERE customer_id=${k.customer_id} AND key_signed_in_at IS NOT NULL
          AND revoked_at IS NULL AND expires_at>now()
        ORDER BY key_signed_in_at DESC OFFSET ${KEY_DEVICE_LIMIT - 1})`;
      await tx`INSERT INTO sessions(hash,customer_id,expires_at,key_signed_in_at)
        VALUES(${sessionHash},${k.customer_id},now()+${KEY_SESSION_DAYS}*interval '1 day',clock_timestamp())`;
      await tx`UPDATE access_keys SET last_used_at=now() WHERE workspace_id=${k.workspace_id}`;
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind)
        VALUES(${k.customer_id},${k.workspace_id},'access_key_sign_in')`;
      return "authenticated" as const;
    });
  }

  /** For a leaked key: it stops working, its devices are signed out and the next one differs. */
  async function revoke(email: string) {
    return db.begin(async (tx) => {
      const [k] = await tx`UPDATE access_keys a SET revoked_at=now(),generation=a.generation+1
        FROM customers c WHERE c.id=a.customer_id AND c.email=${email}
        RETURNING a.customer_id,a.workspace_id`;
      if (!k) return false;
      await tx`UPDATE sessions SET revoked_at=now() WHERE customer_id=${k.customer_id}
        AND key_signed_in_at IS NOT NULL AND revoked_at IS NULL`;
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind)
        VALUES(${k.customer_id},${k.workspace_id},'access_key_revoked')`;
      return true;
    });
  }

  /** Sends the link and the key after a purchase. Only an accepted response counts as sent. */
  async function deliver(email: string) {
    if (!deliverable) return "not_configured" as const;
    const issued = await issue(email);
    if (!issued) return "suppressed" as const;
    const response = await send(deliveryUrl, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + deliveryToken },
      body: JSON.stringify({
        kind: "access_key",
        email,
        accessKey: issued.key,
        plan: issued.tier,
        tokensIncluded: INCLUDED_TOKENS[issued.tier as Tier],
        installUrl: new URL("/get", appUrl).href,
        product: "TRINITY-ONE",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    return response.ok ? ("sent" as const) : ("unavailable" as const);
  }

  return { enabled, deliverable, issue, grant, sell, manage, redeem, revoke, deliver };
}
