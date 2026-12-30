import type { SQL } from "bun";
import { allowChild, allowInvocation } from "./studio-policy";
import {
  NoProviderExecution,
  routeIntelligence,
  type RouterPorts,
} from "../../src/server/intelligence-router.server";
import type { RoutableModel, TokenUsage } from "../../src/domain/intelligence-router";
import type { Tier } from "../../src/domain/types";
import type { OperationIdentity } from "./operations";
import { creditBalance } from "./credits";
import type { ImageInput } from "../../src/domain/media";
import { costBound, price, withinBudget } from "./budget";
import {
  loadConnection,
  openAiContent,
  providerInference,
  rejectedBeforeExecution,
  vaultConfig,
  type Provider,
} from "./connections";
import { isBlocked, modelPreferences } from "./model-preferences";

/** The single route to any model: chat and mission specialists both go through here, so
 * reservation, quota, settlement and ambiguity rules exist exactly once. */
/** Dedicated self-hosted gateway; customer-owned providers have a separate credential vault. */
export function inferenceConfiguration(env: Record<string, string | undefined> = Bun.env) {
  try {
    const url = new URL(env["TRINITY_INFERENCE_URL"] ?? "");
    const token = env["TRINITY_INFERENCE_TOKEN"];
    const models: unknown = env["TRINITY_INFERENCE_MODELS_JSON"]
      ? JSON.parse(env["TRINITY_INFERENCE_MODELS_JSON"])
      : [env["TRINITY_INFERENCE_MODEL"]];
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      !token ||
      !Array.isArray(models) ||
      !models.length ||
      models.length > 20 ||
      models.some((m) => typeof m !== "string" || !/^[a-zA-Z0-9._:/-]{1,120}$/.test(m)) ||
      new Set(models).size !== models.length
    )
      return null;
    const daily = Number(env["TRINITY_INFERENCE_DAILY_LIMIT"] ?? 20);
    if (!Number.isInteger(daily) || daily < 1 || daily > 100) return null;
    return { url: url.href, token, models: models as string[], daily };
  } catch {
    return null;
  }
}
export async function scoped<T>(db: SQL, who: OperationIdentity, fn: (tx: SQL) => Promise<T>) {
  return db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
    return fn(tx);
  });
}
export function inferencePorts(
  db: SQL,
  who: OperationIdentity,
  daily: number,
  infer: RouterPorts["infer"],
  allowManaged = false,
  authorized?: { provider: Provider; version: string },
): RouterPorts {
  const transition = async (
    id: string,
    status: "settled" | "released" | "review",
    actual: number | null = null,
    usage: TokenUsage | null = null,
  ) => {
    await scoped(db, who, async (tx) => {
      const [row] =
        await tx`UPDATE inference_runs SET status=${status},actual=${actual},usage=${usage ? JSON.stringify(usage) : null}::text::jsonb
    WHERE id=${id} AND status='reserved' RETURNING id,model`;
      if (!row) throw new Error("reservation_transition_denied");
      // Replace the reserved upper bound with what the metered usage cost.
      const p = usage && price(row.model);
      if (p)
        await tx`UPDATE inference_runs SET cost_micros=${Math.ceil(usage.input * p.input + usage.output * p.output)}
          WHERE id=${id}`;
    });
  };
  return {
    async reserve(identity, model, maximum) {
      if (
        identity.customerId !== who.customer_id ||
        identity.workspaceId !== who.workspace_id ||
        (model.mode !== "self_hosted" &&
          !(allowManaged && model.mode === "managed") &&
          !(
            authorized &&
            model.mode === "authorized" &&
            model.connectionId === authorized.provider
          )) ||
        !Number.isSafeInteger(maximum) ||
        maximum <= 0
      )
        return null;
      return scoped(db, who, async (tx) => {
        const [w] =
          await tx`SELECT tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
        if (!w?.tier || w.paused) return null;
        if (!(await allowInvocation(tx, identity.requestId, "ai"))) return null;
        const [mission] = await tx`SELECT m.request_id FROM mission_attempts a
          JOIN missions m ON m.id=a.mission_id WHERE a.request_id=${identity.requestId}`;
        if (mission && !(await allowChild(tx, mission.request_id))) return null;
        const [count] =
          await tx`SELECT count(*)::int AS n FROM inference_runs WHERE created_at>=date_trunc('day',now()) AND status<>'released'`;
        if (count.n >= daily) return null;
        const [prior] =
          await tx`SELECT id FROM inference_runs WHERE request_id=${identity.requestId} AND status<>'released'`;
        if (prior) return null;
        if (!(await withinBudget(tx, maximum, model.id))) return null;
        if (model.mode === "authorized") {
          const [connection] =
            await tx`SELECT version FROM provider_connections WHERE provider=${authorized!.provider}`;
          if (connection?.version !== authorized!.version) return null;
        }
        if (model.mode === "managed") {
          const balance = await creditBalance(tx, who);
          if (BigInt(maximum) > balance.available) return null;
        }
        const [r] =
          await tx`INSERT INTO inference_runs(customer_id,workspace_id,request_id,model,status,maximum,mode,cost_micros) VALUES(${who.customer_id},${who.workspace_id},${identity.requestId},${model.id},'reserved',${maximum},${model.mode},${costBound(model.id, maximum)}) ON CONFLICT DO NOTHING RETURNING id`;
        return r?.id ?? null;
      });
    },
    infer,
    settle: (id, actual, usage) => transition(id, "settled", actual, usage),
    release: (id) => transition(id, "released"),
    review: (id) => transition(id, "review"),
  };
}
/** Independent of gateway configuration so customer-owned providers share the same cap. */
export function dailyLimit(): number | null {
  const daily = Number(Bun.env["TRINITY_INFERENCE_DAILY_LIMIT"] ?? 20);
  return Number.isInteger(daily) && daily >= 1 && daily <= 100 ? daily : null;
}

export interface Completion {
  requestId: string;
  modelId?: string | undefined;
  system: string;
  message: string;
  image?: ImageInput | undefined;
  maxInputTokens: number;
  maxOutputTokens: number;
}
export type CompletionResult =
  | { ok: true; modelId: string; text: string; usage: TokenUsage }
  | {
      ok: false;
      code:
        | "model_not_authorized"
        | "inference_not_configured"
        | "unauthorized"
        | "unavailable"
        | "budget_exceeded"
        | "reconciliation_required";
    };
export type Complete = typeof complete;

export async function complete(
  db: SQL,
  who: OperationIdentity,
  tier: Tier,
  input: Completion,
): Promise<CompletionResult> {
  const config = inferenceConfiguration();
  const vault = vaultConfig();
  const prefs = await scoped(db, who, modelPreferences);
  const allowed = (config?.models ?? []).filter((m) => !isBlocked(m, prefs.blocked));
  // The owner's preferred model leads when the caller named none.
  const preferred = allowed.find((m) => m === prefs.preferred);
  const chosen = input.modelId ?? preferred ?? allowed[0];
  if (typeof chosen !== "string" || isBlocked(chosen, prefs.blocked))
    return { ok: false, code: "model_not_authorized" };
  const match = /^byok\/(openai|anthropic|google)\/([a-zA-Z0-9._-]{1,120})$/.exec(chosen);
  const provider = match?.[1] as Provider | undefined;
  if (provider && (!vault || !vault.models[provider].includes(match![2]!)))
    return { ok: false, code: "model_not_authorized" };
  const credential = provider && vault ? await loadConnection(db, who, provider, vault) : null;
  if (provider ? !credential : !config?.models.includes(chosen))
    return { ok: false, code: "model_not_authorized" };
  const daily = dailyLimit();
  if (daily === null) return { ok: false, code: "inference_not_configured" };
  const model: RoutableModel = {
    id: chosen,
    connectionId: credential?.provider ?? "self-hosted",
    mode: credential ? "authorized" : "self_hosted",
    tasks: ["chat"],
    healthy: true,
    enabled: true,
    inputWeight: 1000,
    outputWeight: 1000,
    cacheWeight: 1000,
  };
  // Another operator-configured model is tried only when the caller named none and the first
  // was refused before running. A customer's own provider is never swapped for another.
  const fallback = !input.modelId && !credential;
  const candidates = fallback
    ? [chosen, ...allowed.filter((m) => m !== chosen)].map((id) => ({ ...model, id }))
    : [model];
  const ports = inferencePorts(
    db,
    who,
    daily,
    async (model, _prompt, maxOutputTokens, reservationId) => {
      const { system, message } = input;
      if (credential && match)
        return providerInference(
          credential.provider,
          match[2]!,
          credential.secret,
          system,
          message,
          maxOutputTokens,
          fetch,
          input.image,
        );
      if (!config) throw new Error("inference_not_configured");
      const r = await fetch(config.url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(45000),
        headers: {
          authorization: "Bearer " + config.token,
          "content-type": "application/json",
          "idempotency-key": reservationId,
        },
        body: JSON.stringify({
          model: model.id,
          messages: [
            { role: "system", content: system },
            { role: "user", content: openAiContent(message, input.image) },
          ],
          max_tokens: maxOutputTokens,
          stream: false,
        }),
      });
      if (!r.ok) {
        if (rejectedBeforeExecution(r.status, Boolean(input.image)))
          throw new NoProviderExecution("gateway_rejected");
        throw new Error("gateway_unverified");
      }
      const data = await r.json(),
        answer = data.choices?.[0]?.message?.content,
        usage = data.usage;
      if (typeof answer !== "string" || !usage) throw new Error("usage_unverified");
      return {
        text: answer,
        usage: {
          input: usage.prompt_tokens,
          output: usage.completion_tokens,
          cachedInput: usage.prompt_tokens_details?.cached_tokens ?? 0,
        },
      };
    },
    false,
    credential ?? undefined,
  );
  const result = await routeIntelligence(
    ports,
    {
      customerId: who.customer_id,
      workspaceId: who.workspace_id,
      requestId: input.requestId,
    },
    {
      tier,
      active: true,
      authorizedConnections: [model.connectionId],
      managedBalance: 0,
    },
    {
      task: "chat",
      preferredModel: model.id,
      allowFallback: fallback,
      maxInputTokens: input.maxInputTokens,
      maxOutputTokens: input.maxOutputTokens,
    },
    candidates,
    input.message,
  );
  return result.ok
    ? {
        ok: true,
        modelId: result.modelId,
        text: result.result.text,
        usage: result.result.usage,
      }
    : {
        ok: false,
        // The router only says "unavailable"; name the ceiling so nobody retries into it.
        code:
          result.code === "unavailable" &&
          !(await scoped(db, who, (tx) =>
            withinBudget(tx, (input.maxInputTokens + input.maxOutputTokens) * 1000, chosen),
          ))
            ? "budget_exceeded"
            : result.code,
      };
}
