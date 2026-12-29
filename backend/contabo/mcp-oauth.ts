/** Signing in to a tool server with OAuth 2.1: discovery (RFC 9728 and 8414), registration
 * (RFC 7591), PKCE, refresh and revocation. Every address here comes from a third party, so all
 * requests pass the egress guard and tokens are only ever stored sealed. */
import type { SQL } from "bun";
import { publicUrl } from "../../src/domain/actions/network";
import { seal, unseal } from "./connections";
import { scoped } from "./gateway";
import { randomSecret, redirectUri } from "./google-oauth";
import type { OperationIdentity } from "./operations";
import { createEgress } from "./runtimes/egress";

export type OAuthSend = (url: string, init: RequestInit) => Promise<Response>;

let proxy: ReturnType<typeof createEgress> | undefined;
export const guardedSend: OAuthSend = async (url, init) =>
  fetch(url, {
    ...init,
    proxy: (await (proxy ??= createEgress())).url,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });

export interface TokenBundle {
  access: string;
  refresh?: string;
  expiresAt: number;
  clientId: string;
  tokenEndpoint: string;
  revocationEndpoint?: string;
  resource: string;
}

const https = (value: unknown) => publicUrl(value, ["https:"])?.href ?? null;
const bindTo = (who: OperationIdentity, url: string, id: string) => ({
  ...who,
  provider: "mcp:" + url,
  version: id,
});

async function document(url: string, send: OAuthSend) {
  const res = await send(url, { headers: { accept: "application/json" } }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return body && typeof body === "object" ? body : null;
}

/** The path-specific well-known address first, then the host's. */
async function wellKnown(base: URL, name: string, send: OAuthSend) {
  const path = base.pathname.replace(/\/$/, "");
  const found = path ? await document(`${base.origin}/.well-known/${name}${path}`, send) : null;
  return found ?? (await document(`${base.origin}/.well-known/${name}`, send));
}

async function discover(serverUrl: string, send: OAuthSend) {
  const server = new URL(serverUrl);
  const resource = await wellKnown(server, "oauth-protected-resource", send);
  const listed = (resource?.["authorization_servers"] as unknown[] | undefined)?.[0];
  const issuer = https(listed ?? server.origin);
  if (!issuer) return null;
  const meta =
    (await wellKnown(new URL(issuer), "oauth-authorization-server", send)) ??
    (await wellKnown(new URL(issuer), "openid-configuration", send));
  if (!meta) return null;
  const methods = meta["code_challenge_methods_supported"] as unknown[] | undefined;
  const authorize = https(meta["authorization_endpoint"]);
  const token = https(meta["token_endpoint"]);
  // Without PKCE an intercepted code could be exchanged by someone else.
  if (!authorize || !token || !methods?.includes("S256")) return null;
  return {
    authorize,
    token,
    register: https(meta["registration_endpoint"]),
    revoke: https(meta["revocation_endpoint"]),
  };
}

/** Network calls happen outside any database transaction. */
export async function startSignIn(
  db: SQL,
  who: OperationIdentity,
  connection: { id: string; url: string },
  options: { appUrl: string; vaultKey: string; send: OAuthSend },
) {
  const found = await discover(connection.url, options.send);
  if (!found) return { error: "oauth_not_offered" };
  if (!found.register) return { error: "oauth_registration_unsupported" };
  const redirect = redirectUri(options.appUrl);
  const registered = await options
    .send(found.register, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "TRINITY ONE",
        redirect_uris: [redirect],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    })
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, unknown>>) : null))
    .catch(() => null);
  const clientId = registered?.["client_id"];
  if (typeof clientId !== "string") return { error: "oauth_registration_refused" };
  const state = randomSecret();
  const verifier = randomSecret();
  const pending = await seal(
    options.vaultKey,
    bindTo(who, connection.url, connection.id),
    JSON.stringify({
      clientId,
      tokenEndpoint: found.token,
      ...(found.revoke ? { revocationEndpoint: found.revoke } : {}),
      resource: connection.url,
    }),
  );
  await scoped(
    db,
    who,
    async (tx) =>
      tx`INSERT INTO oauth_attempts(state_hash,customer_id,workspace_id,verifier,connection_id,nonce,ciphertext)
        VALUES(${new Bun.CryptoHasher("sha256").update(state).digest("hex")},${who.customer_id},${who.workspace_id},
        ${verifier},${connection.id},${pending.nonce},${pending.ciphertext})`,
  );
  const challenge = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  ).toString("base64url");
  const url = new URL(found.authorize);
  for (const [k, v] of Object.entries({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: connection.url,
  }))
    url.searchParams.set(k, v);
  return { url: url.href };
}

async function requestToken(
  bundle: Pick<TokenBundle, "tokenEndpoint" | "clientId" | "resource">,
  fields: Record<string, string>,
  send: OAuthSend,
) {
  const res = await send(bundle.tokenEndpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams({
      client_id: bundle.clientId,
      resource: bundle.resource,
      ...fields,
    }).toString(),
  }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const access = body?.["access_token"];
  if (typeof access !== "string" || !access || /[\r\n]/.test(access)) return null;
  const refresh = body?.["refresh_token"];
  const seconds = Number(body?.["expires_in"]) || 3600;
  return {
    access,
    expiresAt: Date.now() + seconds * 1000,
    ...(typeof refresh === "string" ? { refresh } : {}),
  };
}

export interface Attempt {
  verifier: string;
  connection_id: string;
  nonce: string;
  ciphertext: string;
}

export async function finishSignIn(
  db: SQL,
  who: OperationIdentity,
  attempt: Attempt,
  code: string,
  options: { appUrl: string; vaultKey: string; send: OAuthSend },
) {
  const [c] = await scoped(
    db,
    who,
    async (tx) => tx`SELECT id,url FROM mcp_connections WHERE id=${attempt.connection_id}`,
  );
  if (!c) return false;
  const pending = JSON.parse(
    await unseal(options.vaultKey, bindTo(who, c.url, c.id), attempt.nonce, attempt.ciphertext),
  ) as Omit<TokenBundle, "access" | "expiresAt">;
  const token = await requestToken(
    pending,
    {
      grant_type: "authorization_code",
      code,
      code_verifier: attempt.verifier,
      redirect_uri: redirectUri(options.appUrl),
    },
    options.send,
  );
  if (!token) return false;
  const sealed = await seal(
    options.vaultKey,
    bindTo(who, c.url, c.id),
    JSON.stringify({ ...pending, ...token }),
  );
  await scoped(
    db,
    who,
    async (tx) =>
      tx`UPDATE mcp_connections SET secret_nonce=${sealed.nonce},secret_ciphertext=${sealed.ciphertext},
        oauth=true,status='pending',updated_at=now() WHERE id=${c.id}`,
  );
  return true;
}

/** A usable access token, renewing it shortly before it runs out. Null means sign in again. */
export async function accessToken(
  db: SQL,
  who: OperationIdentity,
  connection: { id: string; url: string },
  stored: string,
  options: { vaultKey: string; send: OAuthSend },
): Promise<string | null> {
  const bundle = JSON.parse(stored) as TokenBundle;
  if (bundle.expiresAt > Date.now() + 60_000) return bundle.access;
  if (!bundle.refresh) return null;
  const token = await requestToken(
    bundle,
    { grant_type: "refresh_token", refresh_token: bundle.refresh },
    options.send,
  );
  if (!token) return null;
  const sealed = await seal(
    options.vaultKey,
    bindTo(who, connection.url, connection.id),
    JSON.stringify({ ...bundle, ...token }),
  );
  await scoped(
    db,
    who,
    async (tx) =>
      tx`UPDATE mcp_connections SET secret_nonce=${sealed.nonce},secret_ciphertext=${sealed.ciphertext},
        updated_at=now() WHERE id=${connection.id} AND oauth`,
  );
  return token.access;
}

/** Best effort: the stored tokens are deleted whether or not the provider answers. */
export async function revokeTokens(stored: string, send: OAuthSend) {
  const bundle = JSON.parse(stored) as TokenBundle;
  if (!bundle.revocationEndpoint) return;
  await send(bundle.revocationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: bundle.clientId,
      token: bundle.refresh ?? bundle.access,
    }).toString(),
  }).catch(() => {});
}
