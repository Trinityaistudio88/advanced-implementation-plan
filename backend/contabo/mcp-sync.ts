import type { SQL } from "bun";
import { openSecret, toolHash, type StoredTool } from "./action-engine";
import { scoped } from "./gateway";
import { guardedSend, type OAuthSend } from "./mcp-oauth";
import type { OperationIdentity } from "./operations";
import type { mcpRuntime } from "./runtimes/mcp";

/** Reads each pending server's tool list. A changed definition loses its earlier permission. */
export async function syncConnections(
  db: SQL,
  who: OperationIdentity,
  mcp: ReturnType<typeof mcpRuntime>,
  vaultKey?: string,
  send: OAuthSend = guardedSend,
) {
  const pending = await scoped(
    db,
    who,
    async (tx) =>
      tx`SELECT id,url,oauth,secret_nonce,secret_ciphertext,tools,updated_at::text AS revision FROM mcp_connections WHERE status='pending' AND kind='mcp'`,
  );
  for (const c of pending) {
    let tools: StoredTool[] | null = null;
    try {
      const target = await openSecret(
        who,
        {
          id: c.id,
          kind: "mcp",
          url: c.url,
          nonce: c.secret_nonce,
          ciphertext: c.secret_ciphertext,
          oauth: c.oauth,
        },
        vaultKey,
        { db, send },
      );
      const found = await mcp.discover(target, AbortSignal.timeout(20_000));
      const before: StoredTool[] = typeof c.tools === "string" ? JSON.parse(c.tools) : c.tools;
      tools = found.map((t) => {
        const hash = toolHash(t);
        const old = before.find((b) => b.name === t.name && b.hash === hash);
        return { ...t, hash, enabled: old?.enabled ?? false, mode: old?.mode ?? "change" };
      });
    } catch {
      console.error(JSON.stringify({ event: "mcp_discovery_failed", connection: c.id }));
    }
    await scoped(
      db,
      who,
      async (tx) =>
        tx`UPDATE mcp_connections SET status=${tools ? "ready" : "error"},
          tools=COALESCE(${tools ? JSON.stringify(tools) : null}::text::jsonb,tools),updated_at=now()
          WHERE id=${c.id} AND status='pending' AND updated_at::text=${c.revision}
            AND secret_nonce IS NOT DISTINCT FROM ${c.secret_nonce}
            AND secret_ciphertext IS NOT DISTINCT FROM ${c.secret_ciphertext}`,
    );
  }
}
