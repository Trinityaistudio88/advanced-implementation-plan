import type { ActionInput, ToolId } from "../../../src/domain/actions/registry";
import { ActionError, type Evidence, type RuntimeAdapter } from "./contract";

/**
 * Rendering untrusted pages happens in its own process with no database and no vault key,
 * so a compromised renderer has nothing to take. These two halves are that boundary.
 */
export function browserService(runtime: RuntimeAdapter, token: string) {
  return async (req: Request): Promise<Response> => {
    if (req.headers.get("authorization") !== "Bearer " + token)
      return new Response(null, { status: 401 });
    if (new URL(req.url).pathname === "/health")
      return new Response(null, { status: (await runtime.health()) ? 200 : 503 });
    const { tool, input } = (await req.json()) as { tool: ToolId; input: ActionInput };
    if (req.method !== "POST" || !runtime.tools.includes(tool))
      return new Response(null, { status: 404 });
    try {
      return Response.json({
        evidence: await runtime.execute(tool, input, { signal: req.signal }),
      });
    } catch (error) {
      const e = error instanceof ActionError ? error : new ActionError("browser_failed", true);
      return Response.json({
        error: { code: e.code, effectsPossible: e.effectsPossible, evidence: e.evidence },
      });
    }
  };
}

export function remoteBrowser(url: string, token: string): RuntimeAdapter {
  const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
  return {
    tools: ["browser.read", "browser.act"],
    async health() {
      return fetch(new URL("/health", url), { headers }).then(
        (r) => r.ok,
        () => false,
      );
    },
    async execute(tool, input, { signal }) {
      let body: {
        evidence?: Evidence[];
        error?: { code: string; effectsPossible: boolean; evidence: Evidence[] };
      };
      try {
        const res = await fetch(new URL("/execute", url), {
          method: "POST",
          headers,
          body: JSON.stringify({ tool, input }),
          signal,
        });
        if (!res.ok) throw new ActionError("browser_unavailable", false);
        body = await res.json();
      } catch (error) {
        if (error instanceof ActionError) throw error;
        // The request may have reached the browser, so only reads are known to be harmless.
        throw new ActionError(signal.aborted ? "stopped" : "browser_unavailable", true);
      }
      if (body.error)
        throw new ActionError(body.error.code, body.error.effectsPossible, body.error.evidence);
      return body.evidence ?? [];
    },
    async close() {},
  };
}
