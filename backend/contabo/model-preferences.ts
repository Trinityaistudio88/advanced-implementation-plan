import type { SQL } from "bun";

export interface ModelPreferences {
  preferred: string | null;
  /** Model ids, or prefixes ending in "/" that block a whole provider. */
  blocked: string[];
  maxAgents: number | null;
}

export async function modelPreferences(tx: SQL): Promise<ModelPreferences> {
  const [row] = await tx`SELECT preferred_model,blocked_models,max_agents FROM workspace_budgets`;
  const blocked = row?.blocked_models ?? [];
  return {
    preferred: row?.preferred_model ?? null,
    blocked: typeof blocked === "string" ? JSON.parse(blocked) : blocked,
    maxAgents: row?.max_agents ?? null,
  };
}

export const isBlocked = (model: string, blocked: string[]) =>
  blocked.some((b) => (b.endsWith("/") ? model.startsWith(b) : model === b));

/** Only fields present in the request are changed. Null when any of them is malformed. */
export function parsePreferences(body: Record<string, unknown>): Partial<ModelPreferences> | null {
  const out: Partial<ModelPreferences> = {};
  const id = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 200;
  if ("preferred" in body) {
    if (body["preferred"] !== null && !id(body["preferred"])) return null;
    out.preferred = body["preferred"] as string | null;
  }
  if ("blocked" in body) {
    const list = body["blocked"];
    if (!Array.isArray(list) || list.length > 50 || !list.every(id)) return null;
    out.blocked = list as string[];
  }
  if ("maxAgents" in body) {
    const n = body["maxAgents"];
    if (n !== null && !(Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 20))
      return null;
    out.maxAgents = n as number | null;
  }
  return out;
}

/** An explicitly preferred customer-owned model may lead even without a gateway.
 * Never auto-select a different customer-owned provider or bypass a block. */
export function chooseChatModel(
  requested: unknown,
  prefs: ModelPreferences,
  gatewayModels: string[],
): string | null {
  const allowed = gatewayModels.filter((m) => !isBlocked(m, prefs.blocked));
  if (requested !== undefined && requested !== null)
    return typeof requested === "string" && !isBlocked(requested, prefs.blocked) ? requested : null;
  if (prefs.preferred?.startsWith("byok/"))
    return isBlocked(prefs.preferred, prefs.blocked) ? null : prefs.preferred;
  return allowed.find((m) => m === prefs.preferred) ?? allowed[0] ?? null;
}
