/** Turns an OpenAPI 3 description (JSON) into permissioned operations on one host. */
import { publicUrl } from "./network";

export interface ApiOperation {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  /** Names filled into the path or the query. */
  parameters: { name: string; in: "path" | "query"; required: boolean }[];
  body: boolean;
  /** Header that carries the key; absent means a bearer token. */
  keyHeader?: string;
}
export interface ImportedOperation {
  name: string;
  description: string;
  effect: "read" | "change";
  destructive: boolean;
  operation: ApiOperation;
}

const METHODS = ["get", "post", "put", "patch", "delete"] as const;
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
// Headers that would let a description change where or how a request is authenticated.
const UNSAFE_HEADER = /^(host|cookie|content-length|transfer-encoding|connection|proxy-.*)$/i;

/** `parse` lets the server accept YAML without this module depending on a parser. */
export function importOpenApi(text: string, parse: (text: string) => unknown = JSON.parse) {
  let spec: Record<string, unknown>;
  try {
    spec = record(parse(text));
  } catch {
    return { ok: false as const, error: "openapi_unreadable" };
  }
  if (!String(spec["openapi"] ?? "").startsWith("3."))
    return { ok: false as const, error: "openapi_version_3_required" };
  const server = record((spec["servers"] as unknown[] | undefined)?.[0])["url"];
  const base = publicUrl(server, ["https:"]);
  if (!base || base.search || base.hash)
    return { ok: false as const, error: "openapi_server_invalid" };
  const schemes = Object.values(record(record(spec["components"])["securitySchemes"])).map(record);
  const key = schemes.find((s) => s["type"] === "apiKey");
  const keyHeader =
    key && key["in"] === "header" && /^[A-Za-z0-9-]{1,60}$/.test(String(key["name"]))
      ? String(key["name"])
      : undefined;
  if (keyHeader && UNSAFE_HEADER.test(keyHeader))
    return { ok: false as const, error: "openapi_security_unsupported" };
  const operations: ImportedOperation[] = [];
  const skipped: string[] = [];
  for (const [path, item] of Object.entries(record(spec["paths"]))) {
    for (const method of METHODS) {
      const op = record(record(item)[method]);
      if (!Object.keys(op).length) continue;
      const label = `${method.toUpperCase()} ${path}`;
      const name = String(op["operationId"] ?? label.replace(/[^A-Za-z0-9]+/g, "_")).slice(0, 128);
      const declared = [
        ...((record(item)["parameters"] as unknown[]) ?? []),
        ...((op["parameters"] as unknown[]) ?? []),
      ].map(record);
      const parameters = declared
        .filter((p) => p["in"] === "path" || p["in"] === "query")
        .map((p) => ({
          name: String(p["name"]),
          in: p["in"] as "path" | "query",
          required: p["required"] === true || p["in"] === "path",
        }));
      // Referenced or header parameters cannot be honoured, so the operation is not offered.
      const unusable =
        declared.some((p) => p["$ref"] || (p["in"] === "header" && p["required"])) ||
        !/^\/[A-Za-z0-9._~\-/{}]*$/.test(path) ||
        path.includes("..") ||
        operations.some((o) => o.name === name) ||
        operations.length >= 50;
      if (unusable) {
        skipped.push(label);
        continue;
      }
      operations.push({
        name,
        description: `${label}. ${String(op["summary"] ?? op["description"] ?? "")}`.slice(0, 500),
        effect: method === "get" ? "read" : "change",
        destructive: method === "delete" || op["x-destructive"] === true,
        operation: {
          method: method.toUpperCase() as ApiOperation["method"],
          path,
          parameters,
          body: !!op["requestBody"],
          ...(keyHeader ? { keyHeader } : {}),
        },
      });
    }
  }
  if (!operations.length) return { ok: false as const, error: "openapi_no_operations" };
  return { ok: true as const, base: base.href.replace(/\/$/, ""), operations, skipped };
}

/** Null when the arguments do not match the operation. The host is always the imported one. */
export function buildApiRequest(base: string, op: ApiOperation, args: Record<string, unknown>) {
  const { body, ...rest } = args;
  if (body !== undefined && !op.body) return null;
  const scalar = (v: unknown) => ["string", "number", "boolean"].includes(typeof v);
  if (Object.entries(rest).some(([k, v]) => !scalar(v) || !op.parameters.some((p) => p.name === k)))
    return null;
  if (op.parameters.some((p) => p.required && (rest[p.name] === undefined || rest[p.name] === "")))
    return null;
  let invalid = false;
  const path = op.path.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const value = String(rest[name] ?? "");
    if (!value || /^\.\.?$/.test(value)) invalid = true;
    return encodeURIComponent(value);
  });
  if (invalid) return null;
  const url = new URL(base.replace(/\/$/, "") + path);
  for (const p of op.parameters)
    if (p.in === "query" && rest[p.name] !== undefined)
      url.searchParams.set(p.name, String(rest[p.name]));
  return {
    url: url.href,
    method: op.method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
}
