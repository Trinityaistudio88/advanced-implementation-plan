import { publicUrl } from "./network";

export const HERMES = {
  capabilities: { required: [], description: "Inspect remote Hermes capabilities", effect: "read" },
  start: {
    required: ["input"],
    description: "Admit an approved remote Hermes run (not completion)",
    effect: "change",
  },
  status: { required: ["run_id"], description: "Inspect a remote Hermes run", effect: "read" },
  stop: {
    required: ["run_id"],
    description: "Request a running Hermes run to stop",
    effect: "change",
  },
  cancel: {
    required: ["run_id"],
    description: "Request cancellation of a queued Hermes run",
    effect: "change",
  },
} as const;

export function hermesOrigin(value: unknown): string | null {
  const url = publicUrl(value, ["https:"]);
  return url && url.pathname === "/" && !url.search && !url.hash ? url.origin : null;
}

export function hermesStartAllowed(
  workspace: string | undefined,
  origin: string,
  allowedWorkspace: string | undefined,
  allowedOrigin: string | undefined,
): boolean {
  return (
    !!workspace &&
    workspace === allowedWorkspace &&
    hermesOrigin(origin) !== null &&
    hermesOrigin(origin) === hermesOrigin(allowedOrigin)
  );
}

export const validHermesRunId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);

export function buildHermesRequest(
  base: string,
  name: string,
  args: Record<string, unknown>,
): { url: string; method: "GET" | "POST"; body?: { input: string } } | null {
  const origin = hermesOrigin(base);
  if (!origin || !Object.hasOwn(HERMES, name)) return null;
  if (name === "capabilities")
    return Object.keys(args).length === 0
      ? { url: origin + "/v1/capabilities", method: "GET" }
      : null;
  if (name === "start") {
    const input = args["input"];
    return Object.keys(args).length === 1 &&
      typeof input === "string" &&
      input.trim() &&
      input.length <= 3000
      ? { url: origin + "/v1/runs", method: "POST", body: { input } }
      : null;
  }
  const id = args["run_id"];
  if (Object.keys(args).length !== 1 || !validHermesRunId(id)) return null;
  const path = origin + "/v1/runs/" + id;
  return name === "status"
    ? { url: path, method: "GET" }
    : { url: path + "/" + name, method: "POST" };
}
