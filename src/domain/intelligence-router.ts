import type { Tier } from "./types";
import { hasFeature } from "./entitlements";

export type RoutingTask = "chat" | "reasoning" | "coding" | "vision" | "automation";
export type ProviderMode = "authorized" | "managed" | "self_hosted";
export interface RoutableModel {
  id: string;
  connectionId: string;
  mode: ProviderMode;
  tasks: readonly RoutingTask[];
  healthy: boolean;
  enabled: boolean;
  /** Reference units in thousandths per uncached input, output or cached input token. */
  inputWeight: number;
  outputWeight: number;
  cacheWeight: number;
}
export interface TokenUsage {
  input: number;
  output: number;
  cachedInput: number;
}
export interface RoutingRequest {
  task: RoutingTask;
  preferredModel: string | null;
  allowFallback: boolean;
  maxInputTokens: number;
  maxOutputTokens: number;
}
export interface RoutingContext {
  tier: Tier;
  active: boolean;
  authorizedConnections: readonly string[];
  /** Managed model balance in thousandths of reference units, not dollars. */
  managedBalance: number;
}

/** Proposed one-time offer; grant only upon verified processor fulfillment, never from UI. */
export const CREDIT_PACK = {
  priceMinor: 6900,
  referenceUnits: 625_000_000,
  currency: "USD",
} as const;
const validCount = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Integer accounting avoids rounding a 0.001x model down to free. */
export function referenceMilliunits(model: RoutableModel, usage: TokenUsage): number | null {
  const { input, output, cachedInput } = usage;
  if (
    ![input, output, cachedInput, model.inputWeight, model.outputWeight, model.cacheWeight].every(
      validCount,
    ) ||
    cachedInput > input ||
    model.inputWeight === 0 ||
    model.outputWeight === 0 ||
    model.cacheWeight > model.inputWeight
  )
    return null;
  const total =
    (input - cachedInput) * model.inputWeight +
    output * model.outputWeight +
    cachedInput * model.cacheWeight;
  return validCount(total) ? total : null;
}

/** Pure candidate selection. Actual spend must be atomically reserved before inference. */
export function selectModels(
  context: RoutingContext,
  request: RoutingRequest,
  models: readonly RoutableModel[],
): RoutableModel[] {
  if (
    !context.active ||
    !validCount(context.managedBalance) ||
    !validCount(request.maxInputTokens) ||
    !validCount(request.maxOutputTokens) ||
    request.maxOutputTokens === 0
  )
    return [];
  const candidates = models.filter((model) => {
    if (
      !model.enabled ||
      !model.healthy ||
      !model.tasks.includes(request.task) ||
      !context.authorizedConnections.includes(model.connectionId)
    )
      return false;
    const estimate = referenceMilliunits(model, {
      input: request.maxInputTokens,
      output: request.maxOutputTokens,
      cachedInput: 0,
    });
    return estimate !== null && (model.mode !== "managed" || estimate <= context.managedBalance);
  });
  const preferred = candidates.find((m) => m.id === request.preferredModel);
  if (
    request.preferredModel &&
    !preferred &&
    (!request.allowFallback || !hasFeature(context.tier, "ai.routing"))
  )
    return [];
  const ranked = [...candidates].sort((a, b) => {
    const cost = (m: RoutableModel) =>
      referenceMilliunits(m, {
        input: request.maxInputTokens,
        output: request.maxOutputTokens,
        cachedInput: 0,
      }) ?? Number.MAX_SAFE_INTEGER;
    const priority = (m: RoutableModel) =>
      m.mode === "self_hosted" ? 0 : m.mode === "authorized" ? 1 : 2;
    return priority(a) - priority(b) || cost(a) - cost(b) || a.id.localeCompare(b.id);
  });
  const ordered = preferred ? [preferred, ...ranked.filter((m) => m.id !== preferred.id)] : ranked;
  return request.allowFallback && hasFeature(context.tier, "ai.routing")
    ? ordered
    : ordered.slice(0, 1);
}
