import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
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

/** Uses the official SDK; all of its traffic goes through the egress guard. */
export function mcpRuntime(options: { proxy: string }) {
  async function session<T>(
    target: Connection,
    signal: AbortSignal,
    work: (client: Client) => Promise<T>,
  ): Promise<T> {
    const client = new Client({ name: "trinity-one", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(target.url), {
      requestInit: target.secret ? { headers: { authorization: "Bearer " + target.secret } } : {},
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          proxy: options.proxy,
          // A redirect could carry the bearer token somewhere the customer never approved.
          redirect: "error",
          signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
        }),
    });
    try {
      await client.connect(transport);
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
    discover: (target, signal) =>
      session(target, signal, async (client) =>
        (await client.listTools(undefined, { signal })).tools.slice(0, 50).map((t) => ({
          name: t.name.slice(0, 128),
          description: (t.description ?? "").slice(0, 500),
          inputSchema: t.inputSchema,
          destructiveHint: t.annotations?.destructiveHint === true,
        })),
      ),
    async execute(_tool: ToolId, input: ActionInput, { signal, connection }) {
      const call = input as { tool: string; arguments: Record<string, unknown> };
      if (!connection) throw new ActionError("connection_unavailable", false);
      let sent = false;
      try {
        const result = await session(connection, signal, (client) => {
          sent = true;
          return client.callTool({ name: call.tool, arguments: call.arguments }, undefined, {
            signal,
          });
        });
        const evidence = [
          { kind: "result" as const, content: JSON.stringify(result).slice(0, MAX_RESULT) },
        ];
        if (result.isError) throw new ActionError("tool_reported_error", true, evidence);
        return evidence;
      } catch (error) {
        if (error instanceof ActionError) throw error;
        throw new ActionError(signal.aborted ? "stopped" : "mcp_failed", sent);
      }
    },
    async close() {},
  };
  return adapter;
}
