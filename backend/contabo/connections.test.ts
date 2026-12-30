import { SQL } from "bun";
import { expect, test } from "bun:test";
import {
  connections,
  loadConnection,
  providerInference,
  providerMetadata,
  seal,
  unseal,
  vaultConfig,
} from "./connections";
import { inferencePorts } from "./intelligence";
import type { RoutableModel } from "../../src/domain/intelligence-router";
const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: "trinity_one",
  username: "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 4,
});
const cfg = vaultConfig({
  TRINITY_BYOK_VAULT_KEY: "a".repeat(64),
  TRINITY_BYOK_MODELS_JSON:
    '{"openai":["test-model"],"anthropic":["test-model"],"google":["test-model"]}',
})!;
async function fixture() {
  const [c] =
    await db`INSERT INTO customers(email) VALUES(${crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [w] = await db`INSERT INTO workspaces(customer_id,tier) VALUES(${c.id},'pro') RETURNING id`;
  return { customer_id: c.id, workspace_id: w.id };
}
const request = (method: string, body?: object) =>
  new Request("https://unit.test/v1/connections", {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
test("vault ciphertext binds tenant, provider and version; no plaintext in response; rotation and revocation invalidate reservations", async () => {
  const a = await fixture(),
    b = await fixture();
  const secret = "synthetic-test-secret";
  const save = () =>
    connections(
      db,
      request("POST", { provider: "openai", secret, consent: true }),
      a,
      "/v1/connections",
      cfg,
    );
  expect((await save())!.status).toBe(201);
  const credential = (await loadConnection(db, a, "openai", cfg))!;
  expect(credential.secret).toBe(secret);
  expect(await loadConnection(db, b, "openai", cfg)).toBeNull();
  expect(await db`SELECT * FROM provider_connections`).toHaveLength(0);
  const list = await connections(db, request("GET"), a, "/v1/connections", cfg);
  expect(await list!.text()).not.toContain(secret);
  const binding = { ...a, provider: "openai" as const, version: credential.version };
  const sealed = await seal(cfg.raw, binding, secret);
  expect(sealed.ciphertext).not.toContain(secret);
  expect(await unseal(cfg.raw, binding, sealed.nonce, sealed.ciphertext)).toBe(secret);
  await expect(
    unseal(cfg.raw, { ...binding, ...b }, sealed.nonce, sealed.ciphertext),
  ).rejects.toThrow();
  await expect(unseal("b".repeat(64), binding, sealed.nonce, sealed.ciphertext)).rejects.toThrow();
  const model: RoutableModel = {
    id: "byok/openai/test-model",
    connectionId: "openai",
    mode: "authorized",
    tasks: ["chat"],
    healthy: true,
    enabled: true,
    inputWeight: 1000,
    outputWeight: 1000,
    cacheWeight: 1000,
  };
  const identity = {
    customerId: a.customer_id,
    workspaceId: a.workspace_id,
    requestId: crypto.randomUUID(),
  };
  const ports = inferencePorts(
    db,
    a,
    20,
    async () => {
      throw new Error("no live provider");
    },
    false,
    credential,
  );
  expect(await ports.reserve(identity, model, 100)).not.toBeNull();
  expect((await save())!.status).toBe(201);
  expect(
    await ports.reserve({ ...identity, requestId: crypto.randomUUID() }, model, 100),
  ).toBeNull();
  const replacement = (await loadConnection(db, a, "openai", cfg))!;
  const fresh = inferencePorts(
    db,
    a,
    20,
    async () => {
      throw new Error("no live provider");
    },
    false,
    replacement,
  );
  expect(
    (await connections(db, request("DELETE", { provider: "openai" }), a, "/v1/connections", null))!
      .status,
  ).toBe(200);
  expect(
    await fresh.reserve({ ...identity, requestId: crypto.randomUUID() }, model, 100),
  ).toBeNull();
  expect(await loadConnection(db, a, "openai", cfg)).toBeNull();
});
test("all three provider adapters use fixed endpoints, own credential, no redirects and reported usage", async () => {
  const fixtures = [
    [
      "openai",
      "https://api.openai.com/v1/chat/completions",
      "authorization",
      "Bearer synthetic-key",
      {
        choices: [{ message: { content: "hello" } }],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 5,
          prompt_tokens_details: { cached_tokens: 2 },
        },
      },
    ],
    [
      "anthropic",
      "https://api.anthropic.com/v1/messages",
      "x-api-key",
      "synthetic-key",
      {
        content: [{ type: "text", text: "hello" }],
        usage: {
          input_tokens: 6,
          output_tokens: 5,
          cache_read_input_tokens: 2,
          cache_creation_input_tokens: 2,
        },
      },
    ],
    [
      "google",
      "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent",
      "x-goog-api-key",
      "synthetic-key",
      {
        candidates: [{ content: { parts: [{ text: "hello" }] } }],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 3,
          thoughtsTokenCount: 2,
          cachedContentTokenCount: 2,
        },
      },
    ],
  ] as const;
  for (const [provider, url, header, value, response] of fixtures) {
    const send = (async (target: string, init?: RequestInit) => {
      expect(target).toBe(url);
      expect(init!.redirect).toBe("error");
      expect(new Headers(init!.headers).get(header)).toBe(value);
      expect(String(init!.body)).not.toContain("synthetic-key");
      return Response.json(response);
    }) as unknown as typeof fetch;
    expect(
      await providerInference(
        provider,
        "test-model",
        "synthetic-key",
        "system",
        "question",
        100,
        send,
      ),
    ).toEqual({ text: "hello", usage: { input: 10, output: 5, cachedInput: 2 } });
  }
  await expect(
    providerInference(
      "openai",
      "test-model",
      "synthetic-key",
      "system",
      "question",
      100,
      (async () =>
        Response.json({ choices: [{ message: { content: "hello" } }] })) as unknown as typeof fetch,
    ),
  ).rejects.toThrow();
});

test("the vault stays usable when no customer model list is configured", () => {
  // Compose passes unset variables through as empty strings.
  const config = vaultConfig({
    TRINITY_BYOK_VAULT_KEY: "a".repeat(64),
    TRINITY_BYOK_MODELS_JSON: "",
  });
  expect(config?.models.openai).toEqual([]);
});

test("a picture reaches each provider in its own format", async () => {
  const image = { mediaType: "image/jpeg" as const, data: "/9j/AAAA" };
  const replies = {
    openai: {
      choices: [{ message: { content: "a cat" } }],
      usage: { prompt_tokens: 9, completion_tokens: 2 },
    },
    anthropic: {
      content: [{ type: "text", text: "a cat" }],
      usage: { input_tokens: 9, output_tokens: 2 },
    },
    google: {
      candidates: [{ content: { parts: [{ text: "a cat" }] } }],
      usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 2 },
    },
  };
  for (const provider of ["openai", "anthropic", "google"] as const) {
    let sent = "";
    const send = (async (_url: string, init: RequestInit) => {
      sent = String(init.body);
      return Response.json(replies[provider]);
    }) as unknown as typeof fetch;
    const result = await providerInference(
      provider,
      "model-1",
      "k".repeat(30),
      "system",
      "what is this",
      100,
      send,
      image,
    );
    expect(result.text).toBe("a cat");
    expect(sent).toContain(image.data);
    expect(sent).toContain("image/jpeg");
    // A refusal to read the picture is not an unknown outcome.
    await expect(
      providerInference(
        provider,
        "model-1",
        "k".repeat(30),
        "s",
        "p",
        100,
        (async () => new Response("", { status: 400 })) as unknown as typeof fetch,
        image,
      ),
    ).rejects.toThrow("provider_rejected");
  }
});

test("read-only metadata checks use only fixed official model endpoints and never send prompt content", async () => {
  const cases = [
    [
      "openai",
      "https://api.openai.com/v1/models/test-model",
      { object: "model", id: "test-model" },
    ],
    [
      "anthropic",
      "https://api.anthropic.com/v1/models/test-model",
      { type: "model", id: "test-model" },
    ],
    [
      "google",
      "https://generativelanguage.googleapis.com/v1beta/models/test-model",
      { name: "models/test-model" },
    ],
  ] as const;
  for (const [provider, url, body] of cases) {
    const send = (async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(url);
      expect(init?.method).toBe("GET");
      expect(init?.body).toBeUndefined();
      expect(init?.redirect).toBe("error");
      return Response.json(body);
    }) as unknown as typeof fetch;
    expect(await providerMetadata(provider, "test-model", "synthetic-test-secret", send)).toBe(
      "available",
    );
  }
});
test("model metadata verification is owner-consented, rate-limited, isolated, bound to credential rotation", async () => {
  const a = await fixture(),
    b = await fixture();
  const save = (who: typeof a) =>
    connections(
      db,
      request("POST", { provider: "openai", secret: "synthetic-test-secret", consent: true }),
      who,
      "/v1/connections",
      cfg,
    );
  await save(a);
  let calls = 0;
  const send = (async () => {
    calls++;
    return Response.json({ id: "test-model", object: "model" });
  }) as unknown as typeof fetch;
  const verify = (who: typeof a, body: object, transport = send) =>
    connections(db, request("POST", body), who, "/v1/connections/verify", cfg, transport);
  expect((await verify(a, { provider: "openai", model: "test-model" }))?.status).toBe(400);
  expect(
    (await verify(b, { provider: "openai", model: "test-model", consent: true }))?.status,
  ).toBe(404);
  expect(
    (await verify(a, { provider: "openai", model: "wrong-model", consent: true }))?.status,
  ).toBe(403);
  const result = await verify(a, { provider: "openai", model: "test-model", consent: true });
  expect(result?.status).toBe(200);
  expect(await result!.json()).toMatchObject({
    metadata: { status: "available", model: "test-model" },
    inferenceVerified: false,
  });
  expect(
    (await verify(a, { provider: "openai", model: "test-model", consent: true }))?.status,
  ).toBe(429);
  expect(calls).toBe(1);
  const list = await connections(db, request("GET"), a, "/v1/connections", cfg);
  expect((await list!.json()).providers[0].metadata.status).toBe("available");
  await save(a);
  const rotating = (async () => {
    calls++;
    await save(a);
    return Response.json({ id: "test-model", object: "model" });
  }) as unknown as typeof fetch;
  expect(
    (await verify(a, { provider: "openai", model: "test-model", consent: true }, rotating))?.status,
  ).toBe(409);
  const rotated = await connections(db, request("GET"), a, "/v1/connections", cfg);
  expect((await rotated!.json()).providers[0].metadata).toBeNull();
});
