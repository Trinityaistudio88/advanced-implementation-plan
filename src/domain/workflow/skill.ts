import { TOOLS, type ToolId } from "../actions/registry";
import { inputProblems } from "./inputs";
import { asksOwner, simulate, type Definition } from "./graph";

export const SKILL_FORMAT = "trinity.skill/1";
export const SKILL_LIMITS = { name: 120, description: 1000, examples: 10, expect: 200 };

/** What a skill needs and can do. Derived from the definition on every read, never stored, so it
 * cannot disagree with what would actually run. */
export function describeSkill(d: Definition) {
  const actions = d.nodes
    .filter((n) => n.type === "action")
    .map((n) => ({
      step: n.id,
      tool: n.config["tool"] as ToolId,
      input: n.config["input"] as Record<string, unknown>,
    }));
  const text = JSON.stringify(d.nodes.map((n) => n.config));
  const conditions = d.nodes
    .filter((n) => n.type === "condition")
    .map((n) => String(n.config["left"]));
  const references = [...text.matchAll(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g)].map((m) => m[1]!);
  return {
    steps: d.nodes.length,
    tools: [...new Set(actions.map((a) => a.tool))],
    runsCode: d.nodes.some((n) => n.type === "code"),
    /** Base level; a connected app's own operation can be rated higher when it runs. */
    risk: actions.reduce((top, a) => Math.max(top, TOOLS[a.tool]?.risk ?? 5), 0),
    actions,
    approvals: d.nodes.filter(asksOwner).length,
    modelSteps: d.nodes.filter((n) => n.type === "ai" || n.type === "agent").length,
    tokenLimit: d.maxTokens ?? null,
    inputs: [
      ...new Set([...references, ...conditions].filter((p) => /^input(\.|$)/.test(p))),
    ].sort(),
    outputs: d.nodes
      .filter((n) => !d.edges.some((e) => e.from === n.id))
      .map((n) => ({ step: n.id, type: n.type })),
    workflows: [
      ...new Set(
        d.nodes
          .filter((n) => n.type === "workflow" || n.type === "each")
          .map((n) => String(n.config["workflowId"])),
      ),
    ],
  };
}
export type SkillManifest = ReturnType<typeof describeSkill>;

/** A usage example that is also the test: the input, and what a dry run must produce. */
export interface SkillExample {
  name: string;
  input: unknown;
  /** Text some step's output has to contain. */
  contains?: string;
}

export function parseExamples(raw: unknown): SkillExample[] | null {
  if (!Array.isArray(raw) || raw.length > SKILL_LIMITS.examples) return null;
  const out: SkillExample[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const { name, input = {}, contains, ...rest } = item as Record<string, unknown>;
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > SKILL_LIMITS.name ||
      Object.keys(rest).length ||
      (contains !== undefined &&
        (typeof contains !== "string" || contains.length > SKILL_LIMITS.expect)) ||
      out.some((e) => e.name === name.trim())
    )
      return null;
    out.push({ name: name.trim(), input, ...(contains ? { contains } : {}) });
  }
  return out;
}

/** Names of the examples this definition no longer satisfies. Dry run only: nothing is called. */
export const failedExamples = (definition: Definition, examples: SkillExample[]) =>
  examples
    .filter((e) => {
      const result = simulate(definition, e.input);
      return (
        inputProblems(definition.inputs, e.input).length > 0 ||
        result.outcome !== "completed" ||
        (e.contains !== undefined &&
          !result.trace.some((s) => String(s.output ?? "").includes(e.contains!)))
      );
    })
    .map((e) => e.name);

export const toBundle = (
  name: string,
  description: string,
  definition: Definition,
  examples: SkillExample[] = [],
) => ({
  format: SKILL_FORMAT,
  name,
  description,
  definition,
  ...(examples.length ? { examples } : {}),
});

/** "Use the weekly report skill", in English or Spanish. Only an exact saved name counts, so an
 * ordinary request is never mistaken for one. */
export function requestedSkill<T extends { name: string }>(request: string, skills: T[]) {
  const plain = (s: string) =>
    s
      .toLowerCase()
      .replace(/["“”'.!]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const asked =
    /^(?:please |por favor )?(?:use|run|start|activate|usa|ejecuta|activa|inicia) (?:(?:the|my|la|el|mi) )?(.+)$/.exec(
      plain(request),
    )?.[1];
  if (!asked) return undefined;
  const forms = [
    asked,
    asked.replace(/^(?:skill|habilidad) /, ""),
    asked.replace(/ (?:skill|habilidad)$/, ""),
  ];
  return skills.find((s) => forms.includes(plain(s.name)));
}

/** A file from outside is data. Anything beyond the known fields is refused rather than
 * ignored; the definition is then validated like any draft. */
export function parseBundle(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { format, name, description, definition, examples, ...rest } = raw as Record<
    string,
    unknown
  >;
  if (format !== SKILL_FORMAT || Object.keys(rest).length) return null;
  return { name, description, definition, examples };
}

export function matchesSkill(
  skill: { name: string; description: string; manifest: { tools: string[] } },
  query: string,
) {
  const hay = [skill.name, skill.description, ...skill.manifest.tools].join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}
