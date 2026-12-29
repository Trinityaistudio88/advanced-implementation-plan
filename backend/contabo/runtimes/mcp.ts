import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport, SseError } from "@modelcontextprotocol/sdk/client/sse.js";
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { toolHash } from "../action-engine";
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import { localName, localServers } from "../local-servers";
import type { ActionInput, ToolId } from "../../../src/domain/actions/registry";
import { ActionError, type RuntimeAdapter, type RuntimeContext } from "./contract";

const MAX_RESULT = 20_000;
export interface DiscoveredTool {
  name: string;
  description: string;
  inputSchema: unknown;
  destructiveHint: boolean;
}
type Connection = NonNullable<RuntimeContext["connection"]>;

const status = (e: unknown) =>
  e instanceof StreamableHTTPError || e instanceof SseError ? e.code : undefined;
const rejected = (e: unknown) =>
  e instanceof UnauthorizedError || status(e) === 401 || status(e) === 403;

/** Resources and prompts become ordinary entries in the tool list, so they are permitted,
 * approved and recorded exactly like tools. A slash keeps them apart from server tool names. */
const extra = (name: string, description: string, argument?: string): DiscoveredTool => ({
  name,
  description,
  inputSchema: {
    type: "object",
    properties: argument ? { [argument]: { type: "string" } } : {},
  },
  destructiveHint: false,
});

function builtin(client: Client, name: string, args: Record<string, unknown>, signal: AbortSignal) {
  const options = { signal };
  if (name === "resources/list") return client.listResources(undefined, options);
  if (name === "resources/read")
    return client.readResource({ uri: String(args["uri"] ?? "") }, options);
  if (name === "prompts/list") return client.listPrompts(undefined, options);
  if (name === "prompts/get")
    return client.getPrompt({ name: String(args["name"] ?? "") }, options);
  return null;
}

/** Uses the official SDK; all of its traffic goes through the egress guard. */
export function mcpRuntime(options: { proxy: string }) {
  /** Read the same bounded catalog during discovery and immediately before dispatch.
   * Reject ambiguous or oversized names and descriptors instead of truncating the hash. */
  async function catalog(client: Client, signal: AbortSignal): Promise<DiscoveredTool[]> {
    const has = client.getServerCapabilities() ?? {};
    const listed = [];
    let cursor: string | undefined;
    if (has.tools) {
      for (let page = 0; page < 4; page++) {
        const result = await client.listTools(cursor ? { cursor } : undefined, { signal });
        listed.push(...result.tools);
        cursor = result.nextCursor;
        if (!cursor) break;
      }
    }
    if (cursor || listed.length > 200) throw new ActionError("mcp_catalog_changed", false);
    const names = new Set<string>();
    const tools: DiscoveredTool[] = [];
    for (const t of listed) {
      const name = t.name;
      const description = t.description ?? "";
      if (names.has(name)) throw new ActionError("mcp_catalog_changed", false);
      names.add(name);
      if (
        !name ||
        name.length > 128 ||
        name.includes("/") ||
        name.includes("\\") ||
        [...name].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127) ||
        description.length > 500 ||
        JSON.stringify(t.inputSchema).length > 16000
      )
        continue;
      tools.push({
        name,
        description,
        inputSchema: t.inputSchema,
        destructiveHint: t.annotations?.destructiveHint === true,
      });
    }
    if (has.resources)
      tools.push(
        extra("resources/list", "List the documents this server publishes"),
        extra("resources/read", "Read one published document by its address", "uri"),
      );
    if (has.prompts)
      tools.push(
        extra("prompts/list", "List the prompts this server offers"),
        extra("prompts/get", "Get one prompt by name", "name"),
      );
    return tools;
  }

  async function session<T>(
    target: Connection,
    signal: AbortSignal,
    work: (client: Client) => Promise<T>,
  ): Promise<T> {
    const init = {
      requestInit: target.secret ? { headers: { authorization: "Bearer " + target.secret } } : {},
      fetch: (url: string | URL, request?: RequestInit) => {
        if (new URL(url, target.url).origin !== new URL(target.url).origin)
          throw new ActionError("mcp_origin_changed", false);
        return fetch(url, {
          ...request,
          proxy: options.proxy,
          // A redirect could carry the bearer token somewhere the customer never approved.
          redirect: "error",
          signal: request?.signal ? AbortSignal.any([signal, request.signal]) : signal,
        });
      },
    };
    let client = new Client({ name: "trinity-one", version: "1.0.0" });
    const local = localName(target.url);
    try {
      if (local !== null) {
        const server = localServers().get(local);
        if (!server) throw new ActionError("local_server_unavailable", false);
        const transport = new StdioClientTransport({
          command: server.command,
          args: server.args,
          // Only the basics and what was declared; the worker's secrets are not passed on.
          env: { ...getDefaultEnvironment(), ...server.env },
          stderr: "ignore",
        });
        await client.connect(transport, { signal });
        return await work(client);
      }
      try {
        await client.connect(new StreamableHTTPClientTransport(new URL(target.url), init));
      } catch (error) {
        // Servers that predate Streamable HTTP answer it with "not found" or "not allowed".
        if (![400, 404, 405].includes(status(error) ?? 0)) throw error;
        await client.close().catch(() => {});
        client = new Client({ name: "trinity-one", version: "1.0.0" });
        await client.connect(new SSEClientTransport(new URL(target.url), init));
      }
      return await work(client);
    } finally {
      await client.close().catch(() => {});
    }
  }

  const adapter: RuntimeAdapter & {
    discover(target: Connection, signal: AbortSignal): Promise<DiscoveredTool[]>;
  } = {
    tools: ["mcp.call"],
    async health() {
      return true;
    },
    discover: (target, signal) => session(target, signal, (client) => catalog(client, signal)),
    async execute(_tool: ToolId, input: ActionInput, { signal, connection }) {
      const call = input as { tool: string; arguments: Record<string, unknown> };
      if (!connection) throw new ActionError("connection_unavailable", false);
      let sent = false;
      try {
        const result: object = await session(
          connection,
          signal,
          async (client): Promise<object> => {
            const found = (await catalog(client, signal)).find((t) => t.name === call.tool);
            if (
              !connection.expectedToolHash ||
              !found ||
              toolHash(found) !== connection.expectedToolHash
            )
              throw new ActionError("mcp_catalog_changed", false);
            if (signal.aborted) throw new ActionError("stopped", false);
            sent = true;
            return (
              builtin(client, call.tool, call.arguments, signal) ??
              client.callTool({ name: call.tool, arguments: call.arguments }, undefined, {
                signal,
              })
            );
          },
        );
        const evidence = [
          { kind: "result" as const, content: JSON.stringify(result).slice(0, MAX_RESULT) },
        ];
        if ("isError" in result && result.isError)
          throw new ActionError("tool_reported_error", true, evidence);
        return evidence;
      } catch (error) {
        if (error instanceof ActionError) throw error;
        // Refused at the door: nothing ran, and the owner has to reconnect.
        if (rejected(error)) throw new ActionError("credential_rejected", false);
        throw new ActionError(signal.aborted ? "stopped" : "mcp_failed", sent);
      }
    },
    async close() {},
  };
  return adapter;
}
