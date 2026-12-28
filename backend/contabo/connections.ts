import { NoProviderExecution } from "../../src/server/intelligence-router.server";
import type { SQL } from "bun";
import type { OperationIdentity } from "./operations";
import type { GatewayResult } from "../../src/server/intelligence-router.server";
import type { ImageInput } from "../../src/domain/media";

export const providers = ["openai", "anthropic", "google"] as const;
export type Provider = (typeof providers)[number];
const isProvider = (v: unknown): v is Provider => providers.some((p) => p === v);
const modelPattern = /^[a-zA-Z0-9._-]{1,120}$/;
const encoder = new TextEncoder();
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

export function vaultConfig(env = Bun.env) {
  try {
    const raw = env["TRINITY_BYOK_VAULT_KEY"] ?? "";
    if (!/^[0-9a-f]{64}$/i.test(raw)) return null;
    const parsed = JSON.parse(env["TRINITY_BYOK_MODELS_JSON"] || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const models: Record<Provider, string[]> = { openai: [], anthropic: [], google: [] };
    for (const [provider, entries] of Object.entries(parsed)) {
      if (
        !isProvider(provider) ||
        !Array.isArray(entries) ||
        entries.length > 30 ||
        entries.some((m) => typeof m !== "string" || !modelPattern.test(m)) ||
        new Set(entries).size !== entries.length
      )
        return null;
      models[provider] = entries;
    }
    return { raw, models };
  } catch {
    return null;
  }
}
type VaultConfig = NonNullable<ReturnType<typeof vaultConfig>>;
/** `provider` names what the secret belongs to, so ciphertext cannot be moved between uses. */
type Binding = OperationIdentity & { provider: string; version: string };
const aad = (b: Binding) =>
  encoder.encode(JSON.stringify([b.customer_id, b.workspace_id, b.provider, b.version]));
async function key(raw: string) {
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.from(raw.match(/../g)!.map((hex) => parseInt(hex, 16))),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(raw: string, binding: Binding, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(binding) },
    await key(raw),
    encoder.encode(secret),
  );
  return {
    nonce: Buffer.from(iv).toString("base64"),
    ciphertext: Buffer.from(encrypted).toString("base64"),
  };
}
export async function unseal(raw: string, binding: Binding, nonce: string, ciphertext: string) {
  const clear = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(nonce, "base64"), additionalData: aad(binding) },
    await key(raw),
    Buffer.from(ciphertext, "base64"),
  );
  return new TextDecoder().decode(clear);
}
async function scoped<T>(db: SQL, who: OperationIdentity, fn: (tx: SQL) => Promise<T>) {
  return db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
    return fn(tx);
  });
}
export async function connectionOptions(db: SQL, who: OperationIdentity, config = vaultConfig()) {
  const rows = await scoped(db, who, async (tx) => tx`SELECT provider FROM provider_connections`);
  return providers.map((provider) => ({
    provider,
    configured: rows.some((r: { provider: string }) => r.provider === provider),
    models: config?.models[provider] ?? [],
  }));
}
export async function loadConnection(
  db: SQL,
  who: OperationIdentity,
  provider: Provider,
  config: VaultConfig,
) {
  const [row] = await scoped(
    db,
    who,
    (tx) =>
      tx`SELECT version,nonce,ciphertext FROM provider_connections WHERE provider=${provider}`,
  );
  if (!row) return null;
  return {
    provider,
    version: row.version as string,
    secret: await unseal(
      config.raw,
      { ...who, provider, version: row.version },
      row.nonce,
      row.ciphertext,
    ),
  };
}
export async function connections(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
  config = vaultConfig(),
): Promise<Response | null> {
  if (path !== "/v1/connections") return null;
  if (req.method === "GET")
    return json("ok", 200, { providers: await connectionOptions(db, who, config) });
  if (req.method !== "POST" && req.method !== "DELETE") return json("method_not_allowed", 405);
  const { provider, secret, consent } = await req.json();
  if (!isProvider(provider)) return json("invalid_provider", 400);
  return scoped(db, who, async (tx) => {
    const [w] =
      await tx`SELECT tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
    if (!w) return json("not_authorized", 403);
    if (req.method === "DELETE") {
      await tx`DELETE FROM provider_connections WHERE provider=${provider}`;
      return json("revoked");
    }
    if (!w.tier || w.paused) return json("not_authorized", 403);
    if (!config?.models[provider].length) return json("provider_not_configured", 503);
    if (consent !== true || typeof secret !== "string" || !/^[!-~]{10,512}$/.test(secret))
      return json("invalid_credential_or_consent", 400);
    const version = crypto.randomUUID();
    const { nonce, ciphertext } = await seal(config.raw, { ...who, provider, version }, secret);
    await tx`INSERT INTO provider_connections(customer_id,workspace_id,provider,version,nonce,ciphertext)
      VALUES(${who.customer_id},${who.workspace_id},${provider},${version},${nonce},${ciphertext})
      ON CONFLICT(workspace_id,provider) DO UPDATE SET version=EXCLUDED.version,nonce=EXCLUDED.nonce,ciphertext=EXCLUDED.ciphertext`;
    return json("stored_unverified", 201);
  });
}

/** Statuses that mean the request was turned away, so nothing ran and nothing was billed.
 * Anything else, including server errors and timeouts, stays unknown and is never retried. */
export const rejectedBeforeExecution = (status: number, attached = false) =>
  [401, 403, 404, 429].includes(status) ||
  // A model that cannot read pictures refuses the request while validating it.
  (attached && [400, 413, 415].includes(status));

/** Message content in the OpenAI-compatible shape, used by OpenAI and the self-hosted gateway. */
export const openAiContent = (text: string, image?: ImageInput) =>
  image
    ? [
        { type: "text", text },
        { type: "image_url", image_url: { url: `data:${image.mediaType};base64,${image.data}` } },
      ]
    : text;

/** Fixed official endpoints only. No redirected credentials or unverified usage. */
export async function providerInference(
  provider: Provider,
  model: string,
  secret: string,
  system: string,
  prompt: string,
  maxOutputTokens: number,
  send = fetch,
  image?: ImageInput,
): Promise<GatewayResult> {
  if (!modelPattern.test(model)) throw new Error("invalid_model");
  const headers: Record<string, string> = { "content-type": "application/json" };
  let url: string;
  let body: object;
  if (provider === "openai") {
    url = "https://api.openai.com/v1/chat/completions";
    headers["authorization"] = "Bearer " + secret;
    body = {
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: openAiContent(prompt, image) },
      ],
      max_completion_tokens: maxOutputTokens,
      stream: false,
    };
  } else if (provider === "anthropic") {
    url = "https://api.anthropic.com/v1/messages";
    headers["x-api-key"] = secret;
    headers["anthropic-version"] = "2023-06-01";
    body = {
      model,
      system,
      messages: [
        {
          role: "user",
          content: image
            ? [
                {
                  type: "image",
                  source: { type: "base64", media_type: image.mediaType, data: image.data },
                },
                { type: "text", text: prompt },
              ]
            : prompt,
        },
      ],
      max_tokens: maxOutputTokens,
    };
  } else {
    url =
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model) +
      ":generateContent";
    headers["x-goog-api-key"] = secret;
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            ...(image ? [{ inlineData: { mimeType: image.mediaType, data: image.data } }] : []),
          ],
        },
      ],
      generationConfig: { maxOutputTokens },
    };
  }
  const r = await send(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(45000),
    headers,
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    if (rejectedBeforeExecution(r.status, Boolean(image)))
      throw new NoProviderExecution("provider_rejected");
    throw new Error("provider_unverified");
  }
  const data = await r.json();
  let text: unknown;
  let input: number, output: number, cachedInput: number;
  if (provider === "openai") {
    text = data.choices?.[0]?.message?.content;
    input = data.usage?.prompt_tokens;
    output = data.usage?.completion_tokens;
    cachedInput = data.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  } else if (provider === "anthropic") {
    text = data.content
      ?.filter((b: { type: string }) => b.type === "text")
      .map((b: { text: string }) => b.text)
      .join("\n");
    cachedInput = data.usage?.cache_read_input_tokens ?? 0;
    input = data.usage?.input_tokens + cachedInput + (data.usage?.cache_creation_input_tokens ?? 0);
    output = data.usage?.output_tokens;
  } else {
    text = data.candidates?.[0]?.content?.parts
      ?.filter((b: { thought?: boolean }) => !b.thought)
      .map((b: { text?: string }) => b.text ?? "")
      .join("\n");
    input = data.usageMetadata?.promptTokenCount;
    output =
      data.usageMetadata?.candidatesTokenCount + (data.usageMetadata?.thoughtsTokenCount ?? 0);
    cachedInput = data.usageMetadata?.cachedContentTokenCount ?? 0;
  }
  if (
    typeof text !== "string" ||
    !text.trim() ||
    ![input, output, cachedInput].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    cachedInput > input
  )
    throw new Error("usage_unverified");
  return { text, usage: { input, output, cachedInput } };
}
