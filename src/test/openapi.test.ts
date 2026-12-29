import { describe, expect, it } from "vitest";
import { buildApiRequest, importOpenApi } from "@/domain/actions/openapi";

const spec = (extra: object = {}) =>
  JSON.stringify({
    openapi: "3.1.0",
    servers: [{ url: "https://api.example.com/" }],
    paths: {
      "/a/{id}": {
        parameters: [{ name: "id", in: "path" }],
        get: { parameters: [{ name: "q", in: "query" }] },
        post: { operationId: "send", requestBody: {} },
      },
      "/b": { get: { parameters: [{ $ref: "#/x" }] } },
    },
    ...extra,
  });

describe("API description import", () => {
  it("offers what it can honour and lists the rest", () => {
    const out = importOpenApi(spec());
    expect(out.ok && out.operations.map((o) => [o.name, o.effect])).toEqual([
      ["GET_a_id_", "read"],
      ["send", "change"],
    ]);
    expect(out.ok && out.skipped).toEqual(["GET /b"]);
  });
  it("refuses other formats, private hosts and dangerous key headers", () => {
    expect(importOpenApi("openapi: 3.0.0")).toMatchObject({ error: "openapi_must_be_json" });
    for (const url of ["http://api.example.com", "https://localhost", "https://10.0.0.1"])
      expect(importOpenApi(spec({ servers: [{ url }] }))).toMatchObject({
        error: "openapi_server_invalid",
      });
    const key = {
      components: { securitySchemes: { k: { type: "apiKey", in: "header", name: "Cookie" } } },
    };
    expect(importOpenApi(spec(key))).toMatchObject({ error: "openapi_security_unsupported" });
  });
  it("builds requests only from declared parameters", () => {
    const out = importOpenApi(spec());
    if (!out.ok) throw new Error(out.error);
    const [read, send] = out.operations.map((o) => o.operation);
    expect(buildApiRequest(out.base, read!, { id: "x y", q: "&a=1" })?.url).toBe(
      "https://api.example.com/a/x%20y?q=%26a%3D1",
    );
    expect(buildApiRequest(out.base, read!, {})).toBeNull();
    expect(buildApiRequest(out.base, read!, { id: "1", other: "2" })).toBeNull();
    expect(buildApiRequest(out.base, read!, { id: "1", body: {} })).toBeNull();
    expect(buildApiRequest(out.base, send!, { id: "1", body: { n: 1 } })?.body).toBe('{"n":1}');
  });
});
