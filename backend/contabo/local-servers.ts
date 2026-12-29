/** Tool servers that run as programs beside the worker. Only the person operating this server can
 * declare one, in TRINITY_STDIO_SERVERS; customers choose a declared name and never a command.
 * Declared programs are trusted code: they share the worker's container and its network. */
import type { SQL } from "bun";
import type { OperationIdentity } from "./operations";

export interface LocalServer {
  command: string;
  args: string[];
  env: Record<string, string>;
  /** Account emails allowed to connect it. Nobody else can. */
  owners: string[];
}

export function localServers(raw = Bun.env["TRINITY_STDIO_SERVERS"]): Map<string, LocalServer> {
  const out = new Map<string, LocalServer>();
  if (!raw) return out;
  try {
    for (const [name, v] of Object.entries(JSON.parse(raw) as Record<string, LocalServer>)) {
      const texts = (x: unknown) => Array.isArray(x) && x.every((i) => typeof i === "string");
      if (!/^[a-z0-9-]{1,40}$/.test(name) || typeof v.command !== "string" || !texts(v.owners))
        continue;
      out.set(name, {
        command: v.command,
        args: texts(v.args) ? v.args : [],
        env: v.env ?? {},
        owners: v.owners.map((o) => o.toLowerCase()),
      });
    }
  } catch {
    console.error(JSON.stringify({ event: "stdio_servers_unreadable" }));
  }
  return out;
}

const PREFIX = "stdio://";
export const localUrl = (name: string) => PREFIX + name;
export const localName = (url: string) =>
  url.startsWith(PREFIX) ? url.slice(PREFIX.length) : null;

export async function localServersFor(tx: SQL, who: OperationIdentity): Promise<string[]> {
  const [c] = await tx`SELECT lower(email) AS email FROM customers WHERE id=${who.customer_id}`;
  return [...localServers()].filter(([, s]) => s.owners.includes(c?.email)).map(([name]) => name);
}
