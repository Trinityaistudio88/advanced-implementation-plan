import { hasFeature } from "../entitlements";
import type { Tier } from "../types";
import { publicUrl } from "./network";

/** The one authoritative list of things the system can do outside itself. */
export type Risk = 0 | 1 | 2 | 3 | 4 | 5;
export type ToolId = "browser.read" | "browser.act" | "mcp.call" | "app.call";
/** Tools that act through a saved connection share one permission model. */
export const usesConnection = (tool: ToolId) => tool === "mcp.call" || tool === "app.call";

export interface Tool {
  id: ToolId;
  version: number;
  capability: string;
  risk: Risk;
  /** Only tools without side effects are ever retried automatically. */
  sideEffects: boolean;
  timeoutMs: number;
  maxRetries: number;
  verification: string;
}

export const TOOLS: Record<ToolId, Tool> = {
  "browser.read": {
    id: "browser.read",
    version: 1,
    capability: "Open a public web page and capture its text and a screenshot",
    risk: 1,
    sideEffects: false,
    timeoutMs: 45_000,
    maxRetries: 2,
    verification: "page_loaded_with_successful_status",
  },
  "browser.act": {
    id: "browser.act",
    version: 1,
    capability: "Fill and submit a public web form using approved steps",
    risk: 3,
    sideEffects: true,
    timeoutMs: 90_000,
    maxRetries: 0,
    verification: "expected_text_visible_after_steps",
  },
  "mcp.call": {
    id: "mcp.call",
    version: 1,
    capability: "Call a tool on a connected MCP server",
    // Base level; raised per tool from the customer's classification and server hints.
    risk: 3,
    sideEffects: true,
    timeoutMs: 60_000,
    maxRetries: 0,
    verification: "server_reported_result",
  },
  "app.call": {
    id: "app.call",
    version: 1,
    capability: "Run a catalogued operation in a connected app",
    risk: 3,
    sideEffects: true,
    timeoutMs: 60_000,
    maxRetries: 0,
    verification: "provider_accepted_request",
  },
};

export const STEP_ACTIONS = ["goto", "click", "fill", "select", "press", "waitFor"] as const;
export interface Step {
  action: (typeof STEP_ACTIONS)[number];
  selector?: string;
  value?: string;
  url?: string;
}
/** One step per line: "click <selector>", "fill <selector> <value>". Selectors with spaces
 * are written in quotes. Invalid lines are kept so the server rejects the request visibly. */
export function parseSteps(source: string): Step[] {
  return source
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = /^(\S+)\s+(?:"([^"]+)"|(\S+))(?:\s+(.*))?$/.exec(line);
      const action = (m?.[1] ?? line) as Step["action"];
      const target = m?.[2] ?? m?.[3] ?? "";
      if (action === "goto") return { action, url: target };
      return { action, selector: target, ...(m?.[4] !== undefined ? { value: m[4] } : {}) };
    });
}
export type ActionInput =
  | { url: string }
  | { url: string; steps: Step[]; expectText: string }
  | { connectionId: string; tool: string; arguments: Record<string, unknown> };

const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

function step(raw: unknown): Step | null {
  if (!object(raw)) return null;
  const { action, selector, value, url } = raw;
  if (!STEP_ACTIONS.includes(action as Step["action"])) return null;
  const a = action as Step["action"];
  if (a === "goto") return publicUrl(url) ? { action: a, url: url as string } : null;
  if (!text(selector, 300)) return null;
  if (a === "click" || a === "waitFor") return { action: a, selector };
  return typeof value === "string" && value.length <= 2000 ? { action: a, selector, value } : null;
}

/** Returns a normalized copy containing only known fields, or null. */
export function parseInput(tool: ToolId, raw: unknown): ActionInput | null {
  if (!object(raw)) return null;
  if (usesConnection(tool)) {
    const { connectionId, tool: name, arguments: args = {} } = raw;
    if (!text(connectionId, 36) || !text(name, 128) || !object(args)) return null;
    return JSON.stringify(args).length <= 8000
      ? { connectionId, tool: name, arguments: args }
      : null;
  }
  const url = publicUrl(raw["url"]);
  if (!url) return null;
  if (tool === "browser.read") return { url: url.href };
  const { steps, expectText } = raw;
  if (!Array.isArray(steps) || !steps.length || steps.length > 20 || !text(expectText, 300))
    return null;
  const parsed = steps.map(step);
  return parsed.every((s) => s !== null)
    ? { url: url.href, steps: parsed as Step[], expectText }
    : null;
}

export type Autonomy = "ask_always" | "read_automatically";
export type Decision = "automatic" | "approval" | "approval_with_confirmation" | "denied";

/** Deterministic: no model output can change this decision. */
export function decide(risk: Risk, autonomy: Autonomy): Decision {
  if (risk >= 5) return "denied";
  if (risk === 4) return "approval_with_confirmation";
  return risk <= 1 && autonomy === "read_automatically" ? "automatic" : "approval";
}

export interface McpToolGrant {
  enabled: boolean;
  mode: "read" | "change";
  destructiveHint: boolean;
}
/** A server's own hints are untrusted, so they may raise a risk level but never lower it. */
export function mcpRisk(grant: McpToolGrant): Risk {
  if (!grant.enabled) return 5;
  if (grant.destructiveHint) return 4;
  return grant.mode === "read" ? 1 : 3;
}

export interface ActionLimits {
  dailyActions: number;
  connections: number;
  watches: number;
}
export function actionLimits(tier: Tier): ActionLimits {
  if (!hasFeature(tier, "actions.write")) return { dailyActions: 10, connections: 1, watches: 0 };
  if (!hasFeature(tier, "orchestration.advanced"))
    return { dailyActions: 50, connections: 5, watches: 5 };
  return { dailyActions: 200, connections: 20, watches: 20 };
}

export type ActionStatus =
  | "awaiting_approval"
  | "queued"
  | "executing"
  | "completed"
  | "completed_with_limitations"
  | "failed"
  | "outcome_uncertain"
  | "cancelled"
  | "expired";

export const ACTION_TRANSITIONS: Record<ActionStatus, readonly ActionStatus[]> = {
  awaiting_approval: ["queued", "cancelled", "expired"],
  queued: ["executing", "cancelled", "expired", "failed"],
  executing: ["completed", "failed", "outcome_uncertain", "queued", "cancelled"],
  outcome_uncertain: ["completed_with_limitations", "failed"],
  completed: [],
  completed_with_limitations: [],
  failed: [],
  cancelled: [],
  expired: [],
};
export const canMove = (from: ActionStatus, to: ActionStatus) =>
  ACTION_TRANSITIONS[from].includes(to);

/** Stable serialization, so an approval is bound to exact values and not to key order. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (object(value))
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
