import { describe, expect, it } from "vitest";
import { parseMcpConfig } from "@/domain/capabilities/mcp-config";
import { analyzeGap, discover, statusOf, type Capability } from "@/domain/capabilities/registry";
import { assessRepository, repositorySlug } from "@/domain/capabilities/repository";

const cap = (over: Partial<Capability>): Capability => ({
  id: "x",
  name: "x",
  description: "",
  category: "native",
  version: "1",
  provider: "Trinity",
  inputs: [],
  outputs: "text",
  auth: "session",
  permissions: "",
  environments: ["cloud"],
  dependencies: [],
  cost: "none",
  runs: { succeeded: 0, failed: 0 },
  risk: 1,
  installed: true,
  connected: true,
  authorized: true,
  operational: true,
  lastSuccess: null,
  fallbacks: [],
  ...over,
});

describe("capability registry", () => {
  it("never calls something verified before it has succeeded", () => {
    expect(statusOf(cap({ connected: false }))).toBe("not_connected");
    expect(statusOf(cap({ authorized: false }))).toBe("needs_permission");
    expect(statusOf(cap({ operational: false }))).toBe("offline");
    expect(statusOf(cap({}))).toBe("ready");
    expect(statusOf(cap({ lastSuccess: "2026-01-01" }))).toBe("verified");
    expect(statusOf(cap({ runs: { succeeded: 1, failed: 2 } }))).toBe("degraded");
  });
  it("finds capabilities by meaning across English and Spanish", () => {
    const list = [
      cap({ id: "a", name: "Read a web page", description: "public web page" }),
      cap({ id: "b", name: "Voz", description: "text to speech narration" }),
    ];
    expect(discover(list, "narración").map((c) => c.id)).toEqual(["b"]);
    expect(discover(list, "zzzz")).toEqual([]);
  });
  it("separates covered, needs setup and missing", () => {
    const list = [
      cap({ id: "ai", name: "AI model", description: "write and strategy" }),
      cap({ id: "mail", name: "google: send", description: "Send mail", connected: false }),
    ];
    const needs = analyzeGap("Write a caption, email it and make a video", list);
    expect(Object.fromEntries(needs.map((n) => [n.ability, n.status]))).toEqual({
      "Writing and strategy": "covered",
      Email: "needs_setup",
      "Video generation and editing": "missing",
    });
    expect(needs.find((n) => n.status === "missing")!.suggestions[0]!.how).toBe("mcp");
  });
});

describe("imports", () => {
  it("accepts remote MCP servers and refuses commands and private addresses", () => {
    const out = parseMcpConfig(
      JSON.stringify({
        mcpServers: {
          ok: { url: "https://mcp.example.com/mcp", headers: { Authorization: "Bearer k" } },
          local: { command: "npx", args: ["x"] },
          inside: { url: "http://127.0.0.1/mcp" },
        },
      }),
    )!;
    expect(out.accepted).toEqual([{ name: "ok", url: "https://mcp.example.com/mcp", secret: "k" }]);
    expect(out.refused.map((r) => r.reason)).toEqual(["local_command", "invalid_url"]);
    expect(parseMcpConfig("nope")).toBeNull();
  });
  it("rejects unsupported credentials, insecure URLs, disabled entries and oversized configs", () => {
    const parsed = parseMcpConfig(
      JSON.stringify({
        mcpServers: {
          http: { url: "http://mcp.example.com/mcp" },
          query: { url: "https://mcp.example.com/mcp?key=secret" },
          basic: { url: "https://mcp.example.com/mcp", headers: { Authorization: "Basic xyz" } },
          extra: { url: "https://mcp.example.com/mcp", headers: { "X-API-Key": "x" } },
          env: {
            url: "https://mcp.example.com/mcp",
            headers: { Authorization: "Bearer ${TOKEN}" },
          },
          disabled: { url: "https://mcp.example.com/mcp", disabled: true },
          good: {
            type: "sse",
            url: "https://mcp.example.com/mcp",
            headers: { authorization: "Bearer test" },
          },
        },
      }),
    )!;
    expect(parsed.accepted).toEqual([
      { name: "good", url: "https://mcp.example.com/mcp", secret: "test" },
    ]);
    expect(parsed.refused.map((r) => r.reason)).toEqual([
      "invalid_url",
      "invalid_url",
      "unsupported_auth",
      "unsupported_auth",
      "unsupported_auth",
      "disabled_entry",
    ]);
    expect(
      parseMcpConfig(
        JSON.stringify({
          mcpServers: Object.fromEntries(
            Array.from({ length: 21 }, (_, i) => [
              "server" + i,
              { url: "https://mcp.example.com/mcp" },
            ]),
          ),
        }),
      ),
    ).toBeNull();
  });
  it("judges a repository from metadata", () => {
    const facts = {
      name: "a/b",
      license: "AGPL-3.0",
      language: "TypeScript",
      archived: false,
      pushedAt: "2020-01-01",
      stars: 1,
      files: ["Dockerfile"],
      manifest: { scripts: { postinstall: "x" } },
    };
    const out = assessRepository(facts);
    expect(out.risks).toEqual(["copyleft_license", "unmaintained", "runs_code_on_install"]);
    expect(out.strategy).toBe("separate_container");
    expect(repositorySlug("https://github.com/a/b.git")).toBe("a/b");
    expect(repositorySlug("a/..")).toBeNull();
    expect(repositorySlug("https://evil.example/a/b")).toBeNull();
  });
});
