import {
  buildRequest,
  CONNECTORS,
  type Connector,
  type Provider,
} from "../../../src/domain/actions/connectors";
import { buildApiRequest, type ApiOperation } from "../../../src/domain/actions/openapi";
import type { ActionInput } from "../../../src/domain/actions/registry";
import { googleAccessToken, type GoogleApp } from "../google-oauth";
import { COMPOSITES, type Call } from "./composite";
import { ActionError, type RuntimeAdapter } from "./contract";

const MAX_RESULT = 20_000;

export interface AppsOptions {
  proxy: string;
  google?: GoogleApp | null;
  /** Tests point providers at a local fixture; production always uses the real HTTPS origin. */
  rewrite?: (url: string) => string;
}

export function appRuntime(options: AppsOptions): RuntimeAdapter {
  const rewrite = options.rewrite ?? ((url: string) => url);
  const send = (url: string, init: RequestInit) =>
    // A redirect could carry credentials to another host, so it is an error.
    fetch(rewrite(url), { ...init, proxy: options.proxy, redirect: "error" });
  return {
    tools: ["app.call"],
    async health() {
      return true;
    },
    async execute(_tool, input: ActionInput, { signal, connection }) {
      const call = input as { tool: string; arguments: Record<string, unknown> };
      if (connection?.kind === "openapi") {
        const request = buildApiRequest(
          connection.url,
          connection.operation as ApiOperation,
          call.arguments,
        );
        if (!request) throw new ActionError("invalid_arguments", false);
        const header = (connection.operation as ApiOperation).keyHeader;
        const secret = connection.secret;
        let status: number;
        let text: string;
        try {
          const reply = await send(request.url, {
            method: request.method,
            signal,
            headers: {
              accept: "application/json",
              ...(request.body ? { "content-type": "application/json" } : {}),
              ...(secret
                ? header
                  ? { [header]: secret }
                  : { authorization: "Bearer " + secret }
                : {}),
            },
            ...(request.body ? { body: request.body } : {}),
          });
          status = reply.status;
          text = (await reply.text()).slice(0, MAX_RESULT);
        } catch {
          throw new ActionError(signal.aborted ? "stopped" : "provider_unreachable", true);
        }
        const evidence = [{ kind: "result" as const, content: text || `HTTP ${status}` }];
        if (status === 401) throw new ActionError("credential_rejected", false, evidence);
        if (status >= 300) throw new ActionError("provider_refused", status >= 500, evidence);
        return evidence;
      }
      if (!connection?.secret) throw new ActionError("connection_unavailable", false);
      const provider = connection.kind as Provider;
      const connector: Connector = CONNECTORS[provider];
      const request = buildRequest(provider, call.tool, call.arguments);
      if (!request) throw new ActionError("invalid_arguments", false);
      let token = connection.secret;
      if (connector.auth === "google") {
        const access = options.google
          ? await googleAccessToken(options.google, token, (url, init) =>
              send(url, { ...init, signal }),
            ).catch(() => null)
          : null;
        if (!access) throw new ActionError("authorization_expired", false);
        token = access;
      }
      const composite = COMPOSITES[`${provider}.${call.tool}`];
      if (composite) {
        let changed = false;
        const api: Call = async (method, path, body) => {
          try {
            const reply = await send(connector.origin + path, {
              method,
              signal,
              headers: {
                ...connector.headers,
                authorization: `Bearer ${token}`,
                ...(body ? { "content-type": "application/json; charset=utf-8" } : {}),
              },
              ...(body ? { body: JSON.stringify(body) } : {}),
            });
            changed ||= method !== "GET" && reply.ok;
            const text = await reply.text();
            return { status: reply.status, json: text ? JSON.parse(text) : {} };
          } catch {
            throw new ActionError(
              signal.aborted ? "stopped" : "provider_unreachable",
              changed || method !== "GET",
            );
          }
        };
        const args = Object.fromEntries(
          Object.entries(call.arguments).map(([k, v]) => [k, String(v)]),
        );
        const content = (await composite(api, args)).slice(0, MAX_RESULT);
        return [{ kind: "result" as const, content }];
      }
      let url = request.url;
      if (connector.auth === "path") {
        if (!/^\d+:[\w-]+$/.test(token)) throw new ActionError("authorization_expired", false);
        url = url.replace(connector.origin + "/", `${connector.origin}/bot${token}/`);
      }
      let response: Response;
      let text: string;
      try {
        response = await send(url, {
          method: request.method,
          signal,
          headers: {
            ...connector.headers,
            ...(connector.auth === "path"
              ? {}
              : { authorization: `${connector.auth === "bot" ? "Bot" : "Bearer"} ${token}` }),
            ...(request.body ? { "content-type": "application/json; charset=utf-8" } : {}),
          },
          ...(request.body ? { body: JSON.stringify(request.body) } : {}),
        });
        text = (await response.text()).slice(0, MAX_RESULT);
      } catch {
        // The request may have arrived. The message is withheld: a URL can contain the token.
        throw new ActionError(signal.aborted ? "stopped" : "provider_unreachable", true);
      }
      const evidence = [{ kind: "result" as const, content: text || `HTTP ${response.status}` }];
      // 4xx is a definite refusal; 5xx may have taken effect. Some providers report errors in 200.
      if (response.status === 401) throw new ActionError("credential_rejected", false, evidence);
      if (!response.ok) throw new ActionError("provider_refused", response.status >= 500, evidence);
      if (/^\s*\{\s*"ok"\s*:\s*false/.test(text))
        throw new ActionError("provider_refused", false, evidence);
      return evidence;
    },
    async close() {},
  };
}
