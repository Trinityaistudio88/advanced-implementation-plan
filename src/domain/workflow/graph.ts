import { parseInput, TOOLS, type ToolId } from "../actions/registry";
import { matchesDay, parseCron, type Cron } from "./cron";
import { validInputs, type InputField } from "./inputs";

/** Workflow definitions are data, never code. The runtime and the simulator share `advance`,
 * so what a dry run shows is what the engine does. */
export const NODE_TYPES = [
  "condition",
  "ai",
  "action",
  "agent",
  "approval",
  "notify",
  "wait",
  "recall",
  "workflow",
  "each",
  "ask",
  "remember",
  "verify",
  "format",
  "artifact",
  "code",
] as const;
export type NodeType = (typeof NODE_TYPES)[number];
export type Branch = "success" | "failure" | "true" | "false";
export const OPERATORS = ["eq", "neq", "gt", "lt", "contains", "exists"] as const;

export interface Condition {
  left: string;
  op: (typeof OPERATORS)[number];
  right?: string;
}
export interface WorkflowNode {
  id: string;
  type: NodeType;
  label: string;
  config: Record<string, unknown>;
  position?: { x: number; y: number };
}
export interface WorkflowEdge {
  from: string;
  to: string;
  when?: Branch;
}
export interface Schedule {
  /** Local wall-clock time, so a daily run stays at the same hour across DST changes. */
  at: string;
  timezone: string;
  days: number[];
  /** Runs once on this local date (YYYY-MM-DD) at `at`, instead of repeating. */
  date?: string;
  /** Replaces `at` and `days` when present. */
  cron?: string;
}
export interface Trigger {
  type: "manual" | "schedule" | "webhook" | "watch" | "after";
  schedule?: Schedule;
  /** Webhook sender whose own signature format is accepted. */
  source?: "github";
  /** Poll a read-only action and start when its result changes. */
  watch?: { tool: ToolId; input: Record<string, unknown>; everyMinutes: number };
  /** Start when another automation finishes. */
  after?: { workflowId: string; on: "completed" | "failed" };
  /** What a due run does while an earlier one is unfinished. Skipping is the safe default. */
  overlap?: "skip" | "queue";
}
export interface Definition {
  schema: 1;
  trigger: Trigger;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  /** Hard stop for model use within one run. */
  maxTokens?: number;
  /** Checked before a manual, event or deadline start. */
  inputs?: InputField[];
  /** Saved skills inserted into this automation, so their results can be measured. */
  skills?: { id: string; version: number }[];
  /** Automation that undoes or reports a failed run. It receives the completed step outputs. */
  onFailure?: string;
}

export type NodeStatus = "running" | "waiting" | "completed" | "failed" | "skipped";
export interface NodeState {
  status: NodeStatus;
  output?: unknown;
  error?: string;
  /** Identifier of the action or mission this node is waiting on. */
  ref?: string;
  attempt?: number;
  startedAt?: string;
  tokens?: number;
  requestId?: string;
  inputTokens?: number;
  outputTokens?: number;
  reservedTokens?: number;
  /** Progress of a repeating step. */
  index?: number;
  results?: string[];
}
export type States = Record<string, NodeState>;
export interface Context {
  input: unknown;
  steps: States;
}

export const LIMITS = {
  nodes: 30,
  edges: 60,
  text: 4000,
  waitMinutes: 7 * 24 * 60,
  items: 20,
  /** A model step may gather several sources, so its data allowance is larger. */
  data: 12_000,
  watchMinutes: { min: 15, max: 24 * 60 },
};

const DECIDED = ["approval", "ask"];
/** Steps that stop until the owner answers. Remembering text that came from earlier steps is one
 * of them, so fetched content cannot write itself into memory unseen. */
export const asksOwner = (node: WorkflowNode) =>
  DECIDED.includes(node.type) ||
  (node.type === "remember" &&
    (hasTemplate(node.config["content"]) || node.config["scope"] === "skill"));

/** A list is either a JSON array or one item per line, capped so a run stays bounded. */
export function items(text: string): string[] {
  let list: unknown[] | null = null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed)) list = parsed;
  } catch {
    /* plain text */
  }
  return (list ?? text.split("\n"))
    .map((v) => (typeof v === "string" ? v : JSON.stringify(v)).trim())
    .filter(Boolean)
    .slice(0, LIMITS.items);
}

const ID = /^[a-z][a-z0-9_]{0,31}$/;
const forbidden = (id: string) => Object.hasOwn(Object.prototype, id);
const pathValid = (path: unknown): path is string =>
  typeof path === "string" &&
  /^(input|steps\.[a-z][a-z0-9_]{0,31}\.output)(\.[a-zA-Z0-9_]+)*$/.test(path) &&
  !path.split(".").some(forbidden);
const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown, max = LIMITS.text): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= max;
const REFERENCE = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;
const WORKFLOW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hasTemplate = (v: unknown) => JSON.stringify(v ?? "").includes("{{");

/** Own-property lookup only, so a template can never reach prototypes. */
export function lookup(context: Context, path: string): unknown {
  let value: unknown = context;
  for (const key of path.split(".")) {
    if (forbidden(key)) return undefined;
    if (!isRecord(value) && !Array.isArray(value)) return undefined;
    if (!Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

export function interpolate(template: string, context: Context, max = LIMITS.text): string {
  return template
    .replace(REFERENCE, (_, path: string) => {
      const value = lookup(context, path);
      if (value === undefined || value === null) return "";
      return typeof value === "string" ? value : JSON.stringify(value);
    })
    .slice(0, max);
}

export function evaluate(condition: Condition, context: Context): boolean {
  const left = lookup(context, condition.left);
  if (condition.op === "exists") return left !== undefined && left !== null && left !== "";
  const right = interpolate(condition.right ?? "", context);
  const text = typeof left === "string" ? left : JSON.stringify(left ?? "");
  if (condition.op === "contains") return text.toLowerCase().includes(right.toLowerCase());
  if (condition.op === "eq") return text === right;
  if (condition.op === "neq") return text !== right;
  const [a, b] = [Number(text), Number(right)];
  if (!text.trim() || !right.trim() || Number.isNaN(a) || Number.isNaN(b)) return false;
  return condition.op === "gt" ? a > b : a < b;
}

function nodeError(node: WorkflowNode): string | null {
  const c = node.config;
  switch (node.type) {
    case "condition":
    case "verify":
      return isText(c["left"], 200) &&
        pathValid(c["left"]) &&
        OPERATORS.includes(c["op"] as Condition["op"]) &&
        (c["op"] === "exists" ||
          (typeof c["right"] === "string" && c["right"].length <= LIMITS.text))
        ? null
        : "condition_incomplete";
    case "ai":
      return isText(c["instructions"]) &&
        (c["data"] === undefined ||
          (typeof c["data"] === "string" && c["data"].length <= LIMITS.text))
        ? null
        : "instructions_required";
    case "agent":
      return isText(c["objective"]) ? null : "objective_required";
    case "recall":
      return isText(c["query"], 200) &&
        [undefined, "automation", "skill"].includes(c["scope"] as string | undefined) &&
        (c["scope"] !== "skill" ||
          c["skillId"] === undefined ||
          WORKFLOW_ID.test(String(c["skillId"]))) &&
        [undefined, "memory", "tasks"].includes(c["source"] as string | undefined) &&
        !(c["scope"] === "skill" && c["source"] === "tasks")
        ? null
        : "query_required";
    case "workflow":
      // Which workflow runs is fixed by a person; earlier data can only fill its input.
      return typeof c["workflowId"] === "string" &&
        WORKFLOW_ID.test(c["workflowId"]) &&
        (c["input"] === undefined ||
          (typeof c["input"] === "string" && c["input"].length <= LIMITS.text))
        ? null
        : "workflow_required";
    case "each":
      return typeof c["workflowId"] === "string" &&
        WORKFLOW_ID.test(c["workflowId"]) &&
        isText(c["items"])
        ? null
        : "workflow_and_list_required";
    case "approval":
    case "notify":
    case "ask":
      return isText(c["message"]) ? null : "message_required";
    case "remember":
      // "automation" keeps the note private to this automation; otherwise it is shared memory.
      return isText(c["content"]) &&
        [undefined, "automation", "skill"].includes(c["scope"] as string | undefined) &&
        (c["scope"] !== "skill" ||
          c["skillId"] === undefined ||
          WORKFLOW_ID.test(String(c["skillId"])))
        ? null
        : "content_required";
    case "code":
      // The program is fixed by its author; only the input is filled in from the run.
      return isText(c["code"]) && (c["input"] === undefined || typeof c["input"] === "string")
        ? null
        : "code_required";
    case "format":
      return isText(c["template"]) ? null : "template_required";
    case "artifact":
      // The document being written is chosen by a person; only its text comes from the run.
      return isText(c["name"], 120) && !hasTemplate(c["name"]) && isText(c["content"])
        ? null
        : "name_and_content_required";
    case "wait": {
      const minutes = c["minutes"];
      return Number.isInteger(minutes) &&
        (minutes as number) > 0 &&
        (minutes as number) <= LIMITS.waitMinutes
        ? null
        : "invalid_wait";
    }
    case "action": {
      const input = c["input"];
      if (!isText(c["tool"], 40) || !isRecord(input)) return "action_incomplete";
      // Destinations must be written by a person. Data from earlier steps may only fill the
      // arguments of a connected-app call, so fetched content cannot redirect a request.
      const { arguments: _args, ...fixed } = input;
      if (hasTemplate(c["tool"]) || hasTemplate(fixed)) return "destination_must_be_fixed";
      if (!Object.hasOwn(TOOLS, String(c["tool"]))) return "unknown_tool";
      return parseInput(c["tool"] as ToolId, input) ? null : "invalid_action_input";
    }
  }
}

/** Returns every problem as `code` or `node:code`; an empty list means publishable. */
export function validate(raw: unknown): string[] {
  if (!isRecord(raw) || raw["schema"] !== 1) return ["unsupported_schema"];
  const { trigger, nodes, edges } = raw as unknown as Definition;
  if (!Array.isArray(nodes) || !Array.isArray(edges)) return ["graph_required"];
  if (!nodes.length || nodes.length > LIMITS.nodes) return ["node_count"];
  if (edges.length > LIMITS.edges) return ["edge_count"];
  const errors: string[] = [];
  const { maxTokens } = raw as unknown as Definition;
  if (
    maxTokens !== undefined &&
    !(Number.isSafeInteger(maxTokens) && maxTokens > 0 && maxTokens <= 1_000_000)
  )
    errors.push("invalid_budget");
  const { inputs } = raw as unknown as Definition;
  if (inputs !== undefined && !validInputs(inputs)) errors.push("invalid_inputs");
  // Nothing can supply a value to a timer, a watch or a follow-up.
  else if (inputs?.length && isRecord(trigger) && !["manual", "webhook"].includes(trigger.type))
    errors.push("inputs_need_manual_or_event");
  const { onFailure } = raw as unknown as Definition;
  if (onFailure !== undefined && !(typeof onFailure === "string" && WORKFLOW_ID.test(onFailure)))
    errors.push("invalid_failure_automation");
  if (
    !isRecord(trigger) ||
    !["manual", "schedule", "webhook", "watch", "after"].includes(trigger.type) ||
    (trigger.source !== undefined && (trigger.type !== "webhook" || trigger.source !== "github"))
  )
    errors.push("invalid_trigger");
  else if (trigger.type === "watch" && !validWatch(trigger.watch)) errors.push("invalid_watch");
  else if (
    trigger.type === "after" &&
    !(
      isRecord(trigger.after) &&
      WORKFLOW_ID.test(String(trigger.after.workflowId)) &&
      ["completed", "failed"].includes(trigger.after.on)
    )
  )
    errors.push("invalid_after");
  else if (trigger.type === "schedule" && !validSchedule(trigger.schedule))
    errors.push("invalid_schedule");
  else if (trigger.overlap !== undefined && !["skip", "queue"].includes(trigger.overlap))
    errors.push("invalid_overlap");
  const ids = new Set<string>();
  for (const node of nodes) {
    if (!isRecord(node) || typeof node.id !== "string" || !ID.test(node.id) || forbidden(node.id))
      return ["invalid_node_id"];
    if (ids.has(node.id)) errors.push(`${node.id}:duplicate_id`);
    ids.add(node.id);
    if (
      node.position !== undefined &&
      (!isRecord(node.position) ||
        typeof node.position.x !== "number" ||
        !Number.isFinite(node.position.x) ||
        typeof node.position.y !== "number" ||
        !Number.isFinite(node.position.y))
    )
      errors.push(`${node.id}:invalid_position`);
    if (maxTokens !== undefined && ["agent", "workflow", "each"].includes(node.type))
      errors.push(`${node.id}:delegated_budget_not_supported`);
    if (!NODE_TYPES.includes(node.type) || !isRecord(node.config) || !isText(node.label, 80))
      errors.push(`${node.id}:invalid_node`);
    else {
      const error = nodeError(node);
      if (error) errors.push(`${node.id}:${error}`);
    }
  }
  const seen = new Set<string>();
  for (const e of edges) {
    if (!isRecord(e) || !ids.has(e.from) || !ids.has(e.to)) return [...errors, "dangling_edge"];
    const key = `${e.from}>${e.to}`;
    if (seen.has(key)) errors.push("duplicate_edge");
    seen.add(key);
    const source = nodes.find((n) => n.id === e.from)!;
    const branch = e.when ?? "success";
    const allowed: Branch[] =
      source.type === "condition" ? ["true", "false", "failure"] : ["success", "failure"];
    if (!allowed.includes(branch)) errors.push(`${e.from}:invalid_branch`);
  }
  if (!errors.length && !order(nodes, edges)) errors.push("cycle");
  if (!errors.length) {
    for (const node of nodes) {
      const ancestors = new Set<string>();
      const visit = (id: string) => {
        for (const edge of edges.filter((e) => e.to === id)) {
          if (ancestors.has(edge.from)) continue;
          ancestors.add(edge.from);
          visit(edge.from);
        }
      };
      visit(node.id);
      const paths: string[] = [];
      if (node.type === "condition" || node.type === "verify")
        paths.push(String(node.config["left"]));
      const serialized = JSON.stringify(node.config);
      for (const ref of serialized.matchAll(REFERENCE)) paths.push(ref[1]!);
      for (const path of paths) {
        if (!pathValid(path)) errors.push(`${node.id}:invalid_reference`);
        else if (path.startsWith("steps.") && !ancestors.has(path.split(".")[1]!))
          errors.push(`${node.id}:unbound_reference`);
      }
    }
  }
  return errors;
}

/** Topological order, or null when the graph loops. Loops are not supported. */
export function order(nodes: WorkflowNode[], edges: WorkflowEdge[]): string[] | null {
  const pending = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) pending.set(e.to, (pending.get(e.to) ?? 0) + 1);
  const ready = nodes.filter((n) => !pending.get(n.id)).map((n) => n.id);
  const result: string[] = [];
  while (ready.length) {
    const id = ready.shift()!;
    result.push(id);
    for (const e of edges.filter((x) => x.from === id)) {
      const left = pending.get(e.to)! - 1;
      pending.set(e.to, left);
      if (!left) ready.push(e.to);
    }
  }
  return result.length === nodes.length ? result : null;
}

const SETTLED: NodeStatus[] = ["completed", "failed", "skipped"];
const taken = (edge: WorkflowEdge, source: WorkflowNode, state: NodeState) => {
  if (state.status === "failed") return edge.when === "failure";
  if (state.status !== "completed") return false;
  if (source.type === "condition") return edge.when === String(state.output);
  return (edge.when ?? "success") === "success";
};

/** A node runs once all its predecessors settled and at least one path leads to it. */
export function advance(definition: Definition, states: States) {
  const next: States = { ...states };
  const ready: string[] = [];
  const skipped: string[] = [];
  for (const id of order(definition.nodes, definition.edges) ?? []) {
    if (Object.hasOwn(next, id)) continue;
    const incoming = definition.edges.filter((e) => e.to === id);
    if (!incoming.every((e) => next[e.from] && SETTLED.includes(next[e.from]!.status))) continue;
    const reachable =
      !incoming.length ||
      incoming.some((e) =>
        taken(
          e,
          definition.nodes.find((n) => n.id === e.from)!,
          next[e.from]!,
        ),
      );
    if (reachable) ready.push(id);
    else {
      next[id] = { status: "skipped" };
      skipped.push(id);
    }
  }
  const finished =
    !ready.length &&
    definition.nodes.every((n) => next[n.id] && SETTLED.includes(next[n.id]!.status));
  const unhandled = definition.nodes.some(
    (n) =>
      next[n.id]?.status === "failed" &&
      (["reconciliation_required", "child_outcome_unresolved"].includes(next[n.id]?.error ?? "") ||
        !definition.edges.some((e) => e.from === n.id && e.when === "failure")),
  );
  const outcome = finished ? (unhandled ? ("failed" as const) : ("completed" as const)) : null;
  return { ready, skipped, outcome };
}

/** Dry run: no model, network or storage. Outputs come from the caller's samples. */
export function simulate(
  definition: Definition,
  input: unknown,
  samples: Record<string, unknown> = {},
  failures: string[] = [],
) {
  const states: States = {};
  const trace: { id: string; status: NodeStatus; output?: unknown }[] = [];
  for (;;) {
    const { ready, skipped, outcome } = advance(definition, states);
    for (const id of skipped) {
      states[id] = { status: "skipped" };
      trace.push({ id, status: "skipped" });
    }
    if (outcome) return { simulated: true as const, outcome, trace };
    if (!ready.length && !skipped.length)
      return { simulated: true as const, outcome: "failed" as const, trace };
    for (const id of ready) {
      const node = definition.nodes.find((n) => n.id === id)!;
      const context = { input, steps: states };
      const text = node.config["message"] ?? node.config["content"] ?? node.config["template"];
      const sample = Object.hasOwn(samples, id) ? samples[id] : `sample output of ${id}`;
      const output = failures.includes(id)
        ? undefined
        : node.type === "condition" || node.type === "verify"
          ? evaluate(node.config as unknown as Condition, context)
          : node.type !== "ask" && typeof text === "string"
            ? interpolate(text, context)
            : sample;
      const failed = failures.includes(id) || (node.type === "verify" && output === false);
      const status: NodeStatus = failed ? "failed" : "completed";
      states[id] = { status, output };
      trace.push({ id, status, output });
    }
  }
}

/** What is watched is written by a person, exactly like an action destination. */
function validWatch(w: unknown) {
  if (!isRecord(w) || hasTemplate(w)) return false;
  const every = w["everyMinutes"];
  return (
    Number.isInteger(every) &&
    (every as number) >= LIMITS.watchMinutes.min &&
    (every as number) <= LIMITS.watchMinutes.max &&
    Object.hasOwn(TOOLS, String(w["tool"])) &&
    w["tool"] !== "browser.act" &&
    !!parseInput(w["tool"] as ToolId, w["input"])
  );
}

export function validSchedule(s: unknown): s is Schedule {
  if (!isRecord(s) || typeof s["timezone"] !== "string") return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: s["timezone"] });
  } catch {
    return false;
  }
  if (s["cron"] !== undefined) return s["date"] === undefined && !!parseCron(s["cron"]);
  if (typeof s["at"] !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s["at"])) return false;
  if (s["date"] !== undefined) return isDate(s["date"]);
  const days = s["days"];
  return (
    Array.isArray(days) &&
    !!days.length &&
    days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)
  );
}

const isDate = (v: unknown) =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v)) &&
  new Date(v).toISOString().startsWith(v);

/** When the schedule next fires, or null once a one-off date has passed. */
export function dueAt(schedule: Schedule, after: Date): Date | null {
  if (schedule.date === undefined) return nextRun(schedule, after);
  const day = (t: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: schedule.timezone }).format(t);
  if (day(after) > schedule.date) return null;
  const next = nextRun(schedule, after);
  return day(next) === schedule.date ? next : null;
}

/** The forms of a schedule reduce to one search. */
function calendar(schedule: Schedule): Cron {
  if (schedule.cron !== undefined) return parseCron(schedule.cron)!;
  const [hour, minute] = schedule.at.split(":").map(Number) as [number, number];
  const on = schedule.date?.split("-").map(Number);
  const all = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  return {
    minutes: [minute],
    hours: [hour],
    days: new Set(on ? [on[2]!] : all(31)),
    months: new Set(on ? [on[1]!] : all(12)),
    weekdays: new Set(on ? [0, 1, 2, 3, 4, 5, 6] : schedule.days),
    eitherDay: false,
  };
}

/** Next instant after `after` whose local time matches. Missed runs coalesce into one. */
export function nextRun(schedule: Schedule, after: Date): Date {
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: schedule.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const local = (instant: number) => {
    const p = Object.fromEntries(format.formatToParts(instant).map((x) => [x.type, x.value]));
    return Date.UTC(+p["year"]!, +p["month"]! - 1, +p["day"]!, +p["hour"]!, +p["minute"]!);
  };
  const cron = calendar(schedule);
  const now = local(after.getTime());
  const today = new Date(now);
  // Eight years covers the longest gap between two leap days.
  for (let offset = 0; offset <= 8 * 366; offset++) {
    const day = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + offset);
    if (!matchesDay(cron, new Date(day))) continue;
    for (const hour of cron.hours)
      for (const minute of cron.minutes) {
        const wall = day + (hour * 60 + minute) * 60_000;
        // Cheap skip of times clearly in the past; no zone shifts by more than a few hours.
        if (wall < now - 4 * 3_600_000) continue;
        // Compute possible offsets from either side of the date. Verify the exact local time.
        // A nonexistent wall time is skipped; an ambiguous one fires once, at the earlier instant.
        const offsets = new Set([wall - 86400000, wall, wall + 86400000].map((t) => local(t) - t));
        const instant = [...offsets]
          .map((zoneOffset) => wall - zoneOffset)
          .filter((t) => local(t) === wall)
          .sort((a, b) => a - b)[0];
        if (instant !== undefined && instant > after.getTime()) return new Date(instant);
      }
  }
  throw new Error("no_next_run");
}
