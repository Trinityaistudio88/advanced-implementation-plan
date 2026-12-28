import { GOOGLE_SCOPES } from "../../src/domain/actions/connectors";

export interface GoogleApp {
  clientId: string;
  clientSecret: string;
}
export const googleApp = (env = Bun.env): GoogleApp | null => {
  const clientId = env["GOOGLE_CLIENT_ID"];
  const clientSecret = env["GOOGLE_CLIENT_SECRET"];
  return clientId && clientSecret ? { clientId, clientSecret } : null;
};
type Send = (url: string, init: RequestInit) => Promise<Response>;

export const redirectUri = (appUrl: string) => new URL("/v1/actions/oauth/callback", appUrl).href;

const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
export const randomSecret = () => encode(crypto.getRandomValues(new Uint8Array(32)));

export async function authorizationUrl(
  app: GoogleApp,
  appUrl: string,
  state: string,
  verifier: string,
) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: redirectUri(appUrl),
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: encode(new Uint8Array(digest)),
    code_challenge_method: "S256",
  }).toString();
  return url.href;
}

async function token(app: GoogleApp, fields: Record<string, string>, send: Send) {
  const res = await send("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: app.clientId,
      client_secret: app.clientSecret,
      ...fields,
    }).toString(),
  });
  return res.ok ? ((await res.json()) as Record<string, unknown>) : null;
}

export async function exchangeCode(
  app: GoogleApp,
  appUrl: string,
  code: string,
  verifier: string,
  send: Send,
): Promise<string | null> {
  const body = await token(
    app,
    {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri(appUrl),
    },
    send,
  );
  return typeof body?.["refresh_token"] === "string" ? body["refresh_token"] : null;
}

/** Access tokens are fetched per execution and never stored. */
export async function googleAccessToken(app: GoogleApp, refresh: string, send: Send) {
  const body = await token(app, { grant_type: "refresh_token", refresh_token: refresh }, send);
  return typeof body?.["access_token"] === "string" ? body["access_token"] : null;
}

/** Google redirects here without the strict session cookie. This page repeats the hand-off as a
 * same-origin POST, so only the signed-in customer who started the flow can finish it. */
export const callbackPage = () =>
  new Response(
    `<!doctype html><meta charset="utf-8"><title>TRINITY ONE</title><p id="s">Connecting…</p><script>
const q=new URLSearchParams(location.search);history.replaceState(null,"",location.pathname);
fetch("/v1/actions/oauth/finish",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},
body:JSON.stringify({code:q.get("code")||"",state:q.get("state")||""})})
.then(r=>{if(r.ok)location.replace("/");else document.getElementById("s").textContent="The connection was not completed. Return to TRINITY ONE and try again."})
.catch(()=>{document.getElementById("s").textContent="The connection was not completed."})</script>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
      },
    },
  );
