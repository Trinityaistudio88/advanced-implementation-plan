/** Converts an exported n8n workflow. Nothing is dropped silently: every source node appears in
 * the report, and one that cannot run here becomes an explicit step the owner does by hand. */
import { validate, type Definition, type WorkflowEdge, type WorkflowNode } from "./graph";

export type Conversion = "converted" | "approximated" | "manual" | "replaced" | "disabled";
export interface ImportReport {
  name: string;
  status: Conversion;
  note: string;
}

interface Source {
  name: string;
  type: string;
  disabled?: boolean;
  parameters?: Record<string, unknown>;
}
type Links = Record<string, Record<string, ({ node: string }[] | null)[]>>;

const TRIGGERS = /\.(manualTrigger|webhook|scheduleTrigger|cron|formTrigger|start)$|Trigger$/;
const SECRET = /(key|token|secret|password|auth)=/i;

/** `={{ $json.a.b }}` becomes a reference to the previous step. Any other expression is refused. */
function text(value: unknown, previous: string): string | null {
  if (typeof value !== "string") return value === undefined ? "" : String(value);
  if (!value.startsWith("=")) return value.includes("{{") ? null : value;
  let ok = true;
  const out = value.slice(1).replace(/\{\{(.*?)\}\}/g, (_, raw: string) => {
    const m = /^\s*\$json((?:\.[a-zA-Z0-9_]+)*)\s*$/.exec(raw);
    if (!m) ok = false;
    return `{{${previous}${m?.[1] ?? ""}}}`;
  });
  return ok ? out : null;
}

function schedule(p: Record<string, unknown>) {
  const rule = (p["rule"] as { interval?: Record<string, unknown>[] } | undefined)?.interval?.[0];
  const cron = rule?.["expression"];
  const hour = Number(rule?.["triggerAtHour"] ?? 0);
  const minute = Number(rule?.["triggerAtMinute"] ?? 0);
  const at = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  const days = [0, 1, 2, 3, 4, 5, 6];
  if (typeof cron === "string") return { at: "00:00", days, timezone: "UTC", cron };
  const field = rule?.["field"] ?? "days";
  return rule && field === "days" && Number(rule["daysInterval"] ?? 1) === 1
    ? { at, days, timezone: "UTC" }
    : null;
}

const COMPARE: Record<string, "eq" | "neq" | "gt" | "lt" | "contains" | "exists"> = {
  equals: "eq",
  notEquals: "neq",
  gt: "gt",
  lt: "lt",
  contains: "contains",
  exists: "exists",
};

type Made = Pick<WorkflowNode, "type" | "config"> & { status: Conversion; note: string };

function convert(node: Source, previous: string, firstPath: string): Made | null {
  const p = node.parameters ?? {};
  const kind = node.type.split(".").pop()!;
  const done = (
    type: Made["type"],
    config: Made["config"],
    note = "",
    status: Conversion = "converted",
  ) => ({
    type,
    config,
    note,
    status,
  });
  if (kind === "set") {
    const list = (p["assignments"] as { assignments?: { name: string; value: unknown }[] })
      ?.assignments;
    const lines = list?.map((a) => [a.name, text(a.value, previous)] as const);
    return lines?.length && lines.every(([, v]) => v !== null)
      ? done(
          "format",
          { template: lines.map(([k, v]) => `${k}: ${v}`).join("\n") },
          "Fields become one text",
          "approximated",
        )
      : null;
  }
  if (kind === "wait" && (p["unit"] ?? "seconds") !== "seconds") {
    const factor = { minutes: 1, hours: 60, days: 1440 }[String(p["unit"])];
    return factor ? done("wait", { minutes: Math.ceil(Number(p["amount"] ?? 1) * factor) }) : null;
  }
  if (kind === "httpRequest") {
    const url = p["url"];
    const method = String(p["method"] ?? "GET").toUpperCase();
    return method === "GET" &&
      typeof url === "string" &&
      url.startsWith("https://") &&
      !url.includes("{{") &&
      !SECRET.test(url) &&
      !p["sendHeaders"] &&
      (p["authentication"] ?? "none") === "none"
      ? done(
          "action",
          { tool: "browser.read", input: { url } },
          "Reads the page as text, not as an API response",
          "approximated",
        )
      : null;
  }
  if (kind === "if") {
    const conditions = (p["conditions"] as { conditions?: Record<string, unknown>[] })?.conditions;
    const c = conditions?.length === 1 ? conditions[0]! : null;
    const left = /^=\{\{\s*\$json((?:\.[a-zA-Z0-9_]+)+)\s*\}\}$/.exec(
      String(c?.["leftValue"] ?? ""),
    );
    const op = COMPARE[String((c?.["operator"] as { operation?: string })?.operation)];
    const right = text(c?.["rightValue"], previous);
    return left && op && right !== null
      ? done("condition", { left: firstPath + left[1], op, right })
      : null;
  }
  if (/^(openAi|agent|chainLlm|lmChatOpenAi|chainSummarization)$/.test(kind)) {
    const prompt = text(
      p["text"] ??
        p["prompt"] ??
        (p["messages"] as { values?: { content?: string }[] })?.values?.[0]?.content,
      previous,
    );
    return prompt
      ? done(
          "ai",
          { instructions: prompt.slice(0, 4000), data: `{{${previous}}}` },
          "Uses your configured model",
          "approximated",
        )
      : null;
  }
  return null;
}

export function importN8n(raw: unknown) {
  const source = raw as { name?: string; nodes?: Source[]; connections?: Links } | null;
  if (!source || !Array.isArray(source.nodes) || !source.nodes.length || source.nodes.length > 40)
    return null;
  const nodes = source.nodes.filter(
    (n) => typeof n?.name === "string" && typeof n.type === "string",
  );
  if (
    nodes.length !== source.nodes.length ||
    nodes.some((n) => !n.name.trim() || !n.type.trim()) ||
    new Set(nodes.map((n) => n.name)).size !== nodes.length
  )
    return null;
  const links: Links = source.connections ?? {};
  const object = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);
  const names = new Set(nodes.map((n) => n.name));
  if (!object(links)) return null;
  for (const [name, outputs] of Object.entries(links)) {
    if (!names.has(name) || !object(outputs)) return null;
    for (const groups of Object.values(outputs)) {
      if (!Array.isArray(groups) || groups.length > 40) return null;
      for (const group of groups) {
        if (group === null) continue;
        if (!Array.isArray(group) || group.length > 40) return null;
        if (
          group.some(
            (link) => !object(link) || typeof link["node"] !== "string" || !names.has(link["node"]),
          )
        )
          return null;
      }
    }
  }
  const report: ImportReport[] = [];
  const triggers = nodes.filter((n) => TRIGGERS.test(n.type) && !n.disabled);
  const first = triggers[0];
  let trigger: Definition["trigger"] = { type: "manual" };
  for (const [index, t] of triggers.entries()) {
    const kind = t.type.split(".").pop()!;
    if (index > 0) {
      report.push({
        name: t.name,
        status: "manual",
        note: "Only one trigger is supported; add another automation for this one",
      });
      continue;
    }
    const time = kind === "scheduleTrigger" ? schedule(t.parameters ?? {}) : null;
    if (kind === "webhook") trigger = { type: "webhook" };
    if (time) trigger = { type: "schedule", schedule: time };
    const exact = kind === "manualTrigger" || kind === "webhook" || !!time;
    report.push({
      name: t.name,
      status: exact ? (time ? "approximated" : "converted") : "manual",
      note: time
        ? "Times are read as UTC; check the time zone"
        : exact
          ? ""
          : "Unsupported trigger; start it manually",
    });
  }

  const ids = new Map<string, string>();
  const made: WorkflowNode[] = [];
  // Sub-nodes (models, tools, memory) hang off non-"main" outputs and are not steps.
  const isHelper = (n: Source) => {
    const out = Object.keys(links[n.name] ?? {});
    return out.length > 0 && !out.includes("main");
  };
  const steps = nodes.filter((n) => !triggers.includes(n));
  for (const n of steps) {
    if (n.disabled)
      report.push({ name: n.name, status: "disabled", note: "Disabled in the source" });
    else if (isHelper(n))
      report.push({
        name: n.name,
        status: "replaced",
        note: "Your configured model and tools are used instead",
      });
    else ids.set(n.name, "n" + (ids.size + 1));
  }
  const parents = (name: string) =>
    Object.entries(links).filter(([, outs]) =>
      outs["main"]?.some((o) => o?.some((l) => l.node === name)),
    );
  for (const n of steps) {
    const id = ids.get(n.name);
    if (!id) continue;
    const parent = parents(n.name).map(([p]) => p)[0];
    const fromTrigger = !parent || parent === first?.name;
    const previous = fromTrigger ? "input" : `steps.${ids.get(parent!)}.output`;
    // Malformed provider-specific parameters must not crash the importer, nor
    // be represented as a successfully converted action.
    let converted: Made | null = null;
    try {
      converted = convert(n, previous, previous);
    } catch {
      // The manual placeholder below carries no source code or credentials.
    }
    const step = converted ?? {
      type: "ask" as const,
      config: {
        message: `Do this step yourself: "${n.name.slice(0, 80)}" (n8n ${n.type.split(".").pop()}). Type the result.`,
      },
      status: "manual" as const,
      note: "Not supported here; the run pauses and asks you",
    };
    made.push({ id, type: step.type, label: n.name.slice(0, 80), config: step.config });
    report.push({ name: n.name, status: step.status, note: step.note });
  }

  const edges: WorkflowEdge[] = [];
  for (const [from, outs] of Object.entries(links)) {
    const a = ids.get(from);
    if (!a) {
      // A disabled step in the middle would disconnect the graph, so that is reported.
      if (nodes.find((n) => n.name === from)?.disabled)
        report.push({
          name: from,
          status: "manual",
          note: "Its connections were not kept; reconnect the steps around it",
        });
      continue;
    }
    const isIf = made.find((n) => n.id === a)!.type === "condition";
    outs["main"]?.forEach((targets, output) => {
      for (const link of targets ?? []) {
        const b = ids.get(link.node);
        if (!b) continue;
        const when = isIf
          ? output === 0
            ? "true"
            : "false"
          : output === 0
            ? "success"
            : "failure";
        if (!edges.some((e) => e.from === a && e.to === b)) edges.push({ from: a, to: b, when });
      }
    });
  }
  const definition: Definition = { schema: 1, trigger, nodes: made, edges };
  return {
    name: String(source.name ?? "Imported workflow").slice(0, 120),
    definition,
    report,
    errors: validate(definition),
  };
}
