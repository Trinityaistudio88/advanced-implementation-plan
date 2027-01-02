/**
 * Serves /v1/* on the web app's own origin and forwards it to the TRINITY backend.
 * WHY: the backend requires same-origin calls and a SameSite cookie, and the browser
 * must never learn the backend address or be able to choose an upstream.
 */
const REQUEST_HEADERS = [
  "accept",
  "content-type",
  "cookie",
  "origin",
  "stripe-signature",
  "x-github-event",
  "x-hub-signature-256",
  "x-trinity-ghl-secret",
  "x-trinity-event",
  "x-trinity-signature",
  "x-trinity-timestamp",
];
const RESPONSE_HEADERS = [
  "content-type",
  "cache-control",
  "content-disposition",
  "x-content-type-options",
];
const MAX_BODY_BYTES = 256 * 1024;
const fail = (code: string, status: number) =>
  Response.json({ code }, { status, headers: { "cache-control": "no-store" } });

/** The owner's server. A public address, not a secret: a hosting setting overrides it. */
export const PRODUCTION_BACKEND = "https://api.trinityai.studio";

// WHY production only: development and tests must never reach real accounts by default.
export function backendBase(configured: string | undefined, production: boolean) {
  return configured || (production ? PRODUCTION_BACKEND : undefined);
}

export function isBackendPath(url: string): boolean {
  return new URL(url).pathname.startsWith("/v1/");
}

export async function proxyToBackend(
  request: Request,
  base: string | undefined,
  send: typeof fetch = fetch,
): Promise<Response> {
  if (!base) return fail("backend_not_configured", 503);
  let upstream: URL;
  try {
    upstream = new URL(base);
  } catch {
    return fail("backend_not_configured", 503);
  }
  // Cookies and prompts cross this hop, so plain HTTP is only allowed on the same machine.
  const local = ["localhost", "127.0.0.1"].includes(upstream.hostname);
  if (upstream.protocol !== "https:" && !(local && upstream.protocol === "http:"))
    return fail("backend_insecure", 503);
  const source = new URL(request.url);
  upstream.pathname = source.pathname;
  upstream.search = source.search;
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  let body: ArrayBuffer | null = null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) return fail("request_too_large", 413);
  }
  try {
    const response = await send(upstream, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(90_000),
    });
    const out = new Headers();
    for (const name of RESPONSE_HEADERS) {
      const value = response.headers.get(name);
      if (value) out.set(name, value);
    }
    for (const cookie of response.headers.getSetCookie()) out.append("set-cookie", cookie);
    return new Response(response.body, { status: response.status, headers: out });
  } catch {
    return fail("backend_unavailable", 503);
  }
}
