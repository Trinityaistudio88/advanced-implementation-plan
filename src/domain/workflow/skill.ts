import { TOOLS, type ToolId } from "../actions/registry";
import type { Definition } from "./graph";

export const SKILL_FORMAT = "trinity.skill/1";
export const SKILL_LIMITS = { name: 120, description: 1000 };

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
    /** Base level; a connected app's own operation can be rated higher when it runs. */
    risk: actions.reduce((top, a) => Math.max(top, TOOLS[a.tool]?.risk ?? 5), 0),
    actions,
    approvals: d.nodes.filter((n) => n.type === "approval").length,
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

export const toBundle = (name: string, description: string, definition: Definition) => ({
  format: SKILL_FORMAT,
  name,
  description,
  definition,
});

/** A file from outside is data. Anything beyond the four known fields is refused rather than
 * ignored; the definition is then validated like any draft. */
export function parseBundle(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { format, name, description, definition, ...rest } = raw as Record<string, unknown>;
  if (format !== SKILL_FORMAT || Object.keys(rest).length) return null;
  return { name, description, definition };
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
