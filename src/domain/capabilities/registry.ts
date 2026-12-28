/** One view of everything the assistant can do. It is derived from the authoritative sources
 * (tools, connectors, connections, skills, automations, agents) on every read and never stored,
 * so it cannot claim something those sources do not have. */
import { ABILITIES, CATALOG, type CatalogEntry } from "./catalog";

export interface Capability {
  id: string;
  name: string;
  description: string;
  category: "native" | "app" | "mcp" | "skill" | "workflow" | "agent";
  version: string;
  provider: string;
  inputs: string[];
  outputs: string;
  auth: "none" | "session" | "token" | "oauth";
  permissions: string;
  environments: string[];
  dependencies: string[];
  cost: "none" | "model_tokens" | "provider_billed";
  runs: { succeeded: number; failed: number };
  risk: number;
  installed: boolean;
  connected: boolean;
  authorized: boolean;
  /** Connected, allowed, and its executor is running. */
  operational: boolean;
  lastSuccess: string | null;
  fallbacks: string[];
}

export type Status =
  "not_connected" | "needs_permission" | "offline" | "degraded" | "ready" | "verified";

export function statusOf(c: Capability): Status {
  if (!c.installed || !c.connected) return "not_connected";
  if (!c.authorized) return "needs_permission";
  if (!c.operational) return "offline";
  if (c.runs.failed > c.runs.succeeded) return "degraded";
  // "Verified" means it has actually succeeded here, never that it merely looks configured.
  return c.lastSuccess ? "verified" : "ready";
}

export const usable = (c: Capability) => {
  const s = statusOf(c);
  return s === "ready" || s === "verified" || s === "degraded";
};

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);

/** Ranked by shared words and by shared ability, so "narración" finds a speech tool.
 * Lexical matching, not embeddings: it cannot find a synonym the ability list lacks. */
export function discover(list: Capability[], query: string, limit = 20): Capability[] {
  const asked = words(query);
  if (!asked.length) return list.slice(0, limit);
  const abilities = ABILITIES.filter((a) => a.asks.test(query));
  return list
    .map((c) => {
      const text = `${c.name} ${c.description} ${c.provider} ${c.category}`;
      const have = new Set(words(text));
      const score =
        asked.filter((w) => have.has(w)).length * 2 +
        abilities.filter((a) => a.provides.test(text)).length +
        (usable(c) ? 0.5 : 0);
      return { c, score };
    })
    .filter((x) => x.score >= 1)
    .sort((a, b) => b.score - a.score || a.c.id.localeCompare(b.c.id))
    .slice(0, limit)
    .map((x) => x.c);
}

export interface Need {
  ability: string;
  status: "covered" | "needs_setup" | "missing";
  /** Capability ids that cover it, or that would once set up. */
  by: string[];
  /** Integrations that could supply it. */
  suggestions: Pick<CatalogEntry, "id" | "name" | "how">[];
}

/** What an objective requires compared with what can run now. It only reports: connecting and
 * installing stay the owner's actions. */
export function analyzeGap(objective: string, list: Capability[]): Need[] {
  return ABILITIES.filter((a) => a.asks.test(objective)).map((a) => {
    const able = list.filter((c) => a.provides.test(`${c.name} ${c.description}`));
    const ready = able.filter(usable);
    return {
      ability: a.name,
      status: ready.length ? "covered" : able.length ? "needs_setup" : "missing",
      by: (ready.length ? ready : able).slice(0, 5).map((c) => c.id),
      suggestions: ready.length
        ? []
        : CATALOG.filter((i) => a.from.includes(i.id)).map(({ id, name, how }) => ({
            id,
            name,
            how,
          })),
    };
  });
}
