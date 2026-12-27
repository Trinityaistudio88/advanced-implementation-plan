import {
  referenceMilliunits,
  selectModels,
  type RoutableModel,
  type RoutingContext,
  type RoutingRequest,
  type TokenUsage,
} from "../domain/intelligence-router";

/** Only a server-verified workspace identity may construct this context. */
export interface RouterIdentity {
  customerId: string;
  workspaceId: string;
  requestId: string;
}
export interface GatewayResult {
  text: string;
  usage: TokenUsage;
}
export interface RouterPorts {
  /** Atomically validates active identity and consent, prevents duplicate request ID, applies
   * per-workspace daily/monthly budget and reserves the maximum authorized cost. */
  reserve(
    identity: RouterIdentity,
    model: RoutableModel,
    maxMilliunits: number,
  ): Promise<string | null>;
  /** Authorized gateway adapter; no captured browser sessions or external subscription passwords. */
  infer(
    model: RoutableModel,
    prompt: string,
    maxOutputTokens: number,
    reservationId: string,
  ): Promise<GatewayResult>;
  /** Atomically settle exact metered usage and release excess reservation. Idempotent by ID. */
  settle(reservationId: string, actualMilliunits: number, usage: TokenUsage): Promise<void>;
  /** Only release a reservation on positively confirmed zero charge / no provider execution. */
  release(reservationId: string): Promise<void>;
  /** Unknown outcome stays reserved until trusted reconciliation; never retry ambiguously. */
  review(reservationId: string): Promise<void>;
}
export class NoProviderExecution extends Error {}
export type RouterResult =
  | { ok: true; modelId: string; result: GatewayResult }
  | { ok: false; code: "unauthorized" | "unavailable" | "reconciliation_required" };

export async function routeIntelligence(
  ports: RouterPorts,
  identity: RouterIdentity,
  context: RoutingContext,
  request: RoutingRequest,
  models: readonly RoutableModel[],
  prompt: string,
): Promise<RouterResult> {
  if (
    !identity.customerId ||
    !identity.workspaceId ||
    !identity.requestId ||
    !context.active ||
    !prompt.trim()
  )
    return { ok: false, code: "unauthorized" };
  for (const model of selectModels(context, request, models)) {
    const maximum = referenceMilliunits(model, {
      input: request.maxInputTokens,
      output: request.maxOutputTokens,
      cachedInput: 0,
    });
    if (maximum === null) continue;
    const reservation = await ports.reserve(identity, model, maximum);
    if (!reservation) continue;
    let result: GatewayResult;
    try {
      result = await ports.infer(model, prompt, request.maxOutputTokens, reservation);
    } catch (error) {
      if (error instanceof NoProviderExecution) {
        await ports.release(reservation);
        continue;
      }
      await ports.review(reservation);
      return { ok: false, code: "reconciliation_required" };
    }
    const actual = referenceMilliunits(model, result.usage);
    if (
      actual === null ||
      actual > maximum ||
      result.usage.input > request.maxInputTokens ||
      result.usage.output > request.maxOutputTokens
    ) {
      await ports.review(reservation);
      return { ok: false, code: "reconciliation_required" };
    }
    try {
      await ports.settle(reservation, actual, result.usage);
    } catch {
      await ports.review(reservation);
      return { ok: false, code: "reconciliation_required" };
    }
    return { ok: true, modelId: model.id, result };
  }
  return { ok: false, code: "unavailable" };
}
