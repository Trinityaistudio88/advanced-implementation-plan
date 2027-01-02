import { PRODUCTION_BACKEND, backendBase } from "@/server/backend-proxy.server";
import { describe, expect, it, vi } from "vitest";
import { buildChatPrompt } from "@/domain/live-chat";
import { isBackendPath, proxyToBackend } from "@/server/backend-proxy.server";

describe("chat prompt", () => {
  it("sends the message alone when there is no history", () => {
    expect(buildChatPrompt([], " hello ")).toBe("hello");
  });
  it("keeps the newest turns within the limit and never cuts the request", () => {
    const history = Array.from({ length: 50 }, (_, i) => ({
      role: "user" as const,
      text: `turn ${i} ${"x".repeat(200)}`,
    }));
    const prompt = buildChatPrompt(history, "final question");
    expect(prompt.length).toBeLessThanOrEqual(6000);
    expect(prompt.endsWith("final question")).toBe(true);
    expect(prompt).toContain("turn 49 ");
    expect(prompt).not.toContain("turn 0 ");
  });
});

describe("backend proxy", () => {
  const post = () =>
    new Request("https://app.example/v1/memory?x=1", {
      method: "POST",
      headers: { cookie: "a=b", origin: "https://app.example", "x-forwarded-host": "evil" },
      body: "{}",
    });
  it("matches only the API prefix", () => {
    expect(isBackendPath("https://app.example/v1/me")).toBe(true);
    expect(isBackendPath("https://app.example/actions")).toBe(false);
  });
  it("keeps the headers that machine senders authenticate with", async () => {
    let got = new Headers();
    const names = ["x-hub-signature-256", "x-github-event", "x-trinity-ghl-secret"];
    await proxyToBackend(
      new Request("https://app.example/v1/webhooks/ghl", {
        method: "POST",
        headers: Object.fromEntries(names.map((n) => [n, "v"])),
        body: "{}",
      }),
      "https://api.example",
      (async (_url: unknown, init?: RequestInit) => {
        got = new Headers(init?.headers);
        return new Response("{}");
      }) as typeof fetch,
    );
    expect(names.map((n) => got.get(n))).toEqual(["v", "v", "v"]);
  });
  it("forwards to the configured origin with an allow-list of headers", async () => {
    const send = vi.fn(async (_url: unknown, _init?: unknown) => {
      return new Response("{}", { headers: { "set-cookie": "s=1", "x-internal": "1" } });
    });
    const response = await proxyToBackend(
      post(),
      "https://api.example",
      send as unknown as typeof fetch,
    );
    const [url, init] = send.mock.calls[0]!;
    expect(String(url)).toBe("https://api.example/v1/memory?x=1");
    const headers = (init as { headers: Headers }).headers;
    expect(headers.get("origin")).toBe("https://app.example");
    expect(headers.get("cookie")).toBe("a=b");
    expect(headers.get("x-forwarded-host")).toBeNull();
    expect(response.headers.get("set-cookie")).toBe("s=1");
    expect(response.headers.get("x-internal")).toBeNull();
  });
  it("fails closed when unset, insecure or unreachable", async () => {
    expect((await proxyToBackend(post(), undefined)).status).toBe(503);
    expect((await proxyToBackend(post(), "http://api.example")).status).toBe(503);
    const down = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect((await proxyToBackend(post(), "https://api.example", down)).status).toBe(503);
  });
});

describe("backend address", () => {
  it("defaults to the owner's server only in production and yields to a setting", () => {
    expect(backendBase(undefined, true)).toBe(PRODUCTION_BACKEND);
    expect(backendBase(undefined, false)).toBeUndefined();
    expect(backendBase("https://other.example.com", true)).toBe("https://other.example.com");
  });
});
