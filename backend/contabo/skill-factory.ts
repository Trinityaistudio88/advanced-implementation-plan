/** Where the model proposes automations and skill improvements. It never saves, publishes or
 * grants anything: every result is validated here and reviewed by the owner. */
import type { SQL } from "bun";
import { analyzeGap } from "../../src/domain/capabilities/registry";
import { validImage, type ImageInput } from "../../src/domain/media";
import type { Tier } from "../../src/domain/types";
import {
  assurance,
  improvementProblems,
  regressionChanges,
} from "../../src/domain/workflow/skill-assurance";
import { diff } from "../../src/domain/workflow/edit";
import { validate, simulate, type Definition } from "../../src/domain/workflow/graph";
import {
  describeSkill,
  failedExamples,
  parseExamples,
  requestedSkill,
  type SkillExample,
} from "../../src/domain/workflow/skill";
import { registry } from "./capabilities";
import { trackGap } from "./gaps";
import { scoped, type Complete } from "./gateway";
import type { OperationIdentity } from "./operations";
import { bindSkillMemory } from "./skill-memory";
import { listSkills } from "./studio-skills";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const fromJson = <T>(value: unknown): T =>
  (typeof value === "string" ? JSON.parse(value) : value) as T;
const title = (v: unknown) =>
  typeof v === "string" && v.trim() && v.length <= 120 ? v.trim() : null;

const RULES = `Design a workflow. Reply with JSON only: {"name":string,"definition":{"schema":1,"trigger":{"type":"manual"|"webhook"|"schedule","schedule":{"at":"HH:MM","timezone":IANA,"days":[0-6]}},"nodes":[{"id":lowercase_id,"type":T,"label":string,"config":{}}],"edges":[{"from":id,"to":id,"when":"success"|"failure"|"true"|"false"}]},"examples":[{"name":string,"input":{},"contains":string}]}.
Types and config: recall{query}; condition{left:path,op:"eq"|"neq"|"gt"|"lt"|"contains"|"exists",right}; ai{instructions,data}; agent{objective}; approval{message}; ask{message} (a question whose typed answer is the output); remember{content}; verify{left,op,right} (fails the run when false); format{template}; artifact{name,content} (saves a document); notify{message}; wait{minutes}; action{tool:"browser.read",input:{url}}; each{items:"{{steps.id.output}}",workflowId} and workflow{workflowId} only when the request names an existing automation id.
Declare required inputs as definition.inputs:[{"name":string,"type":"text"|"number"|"boolean"}] when the caller must supply a value. Use {{input.field}} and {{steps.id.output}} for data. No loops. No other node types or tools. Put an approval before anything that shares results. Give up to two examples; omit "contains" unless a format or notify step copies that exact input text.`;

interface Proposal {
  name?: unknown;
  definition: Definition;
  observed?: unknown;
  examples?: unknown;
}

/** Asks once, and once more with the validator's complaints if the first answer is unusable. */
async function propose(
  db: SQL,
  who: OperationIdentity,
  tier: Tier,
  call: Complete,
  message: string,
  image?: ImageInput,
) {
  let problem = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await call(db, who, tier, {
      requestId: crypto.randomUUID(),
      system: RULES,
      message: problem
        ? `${message}\n\nYour previous answer was rejected: ${problem}. Fix it and reply with JSON only.`
        : message,
      image,
      maxInputTokens: 12000,
      maxOutputTokens: 2000,
    });
    if (!result.ok) return { response: json(result.code, 503) };
    try {
      const reply = result.text.slice(result.text.indexOf("{"), result.text.lastIndexOf("}") + 1);
      const proposal = JSON.parse(reply) as Proposal;
      const errors = validate(proposal.definition);
      if (!errors.length) return { proposal, corrected: attempt > 0 };
      problem = errors.slice(0, 8).join(", ");
    } catch {
      problem = "it was not valid JSON";
    }
  }
  return { response: json("generation_invalid", 422, { errors: problem.split(", ") }) };
}

export async function generate(
  db: SQL,
  who: OperationIdentity,
  tier: Tier,
  body: Record<string, unknown>,
  call: Complete,
) {
  const objective = body["objective"];
  if (typeof objective !== "string" || !objective.trim() || objective.length > 2000)
    return json("invalid_request", 400);
  const current = body["definition"];
  if (current !== undefined && JSON.stringify(current).length > 16_000)
    return json("invalid_request", 400);
  const image = body["image"];
  if (image !== undefined && !validImage(image)) return json("invalid_image", 400);
  // Steps the owner did, typed or shown in screenshots, to be turned into an automation.
  const shown = body["demonstration"] === true;
  if (current === undefined && !image) {
    // Asking for a saved skill by name needs no model: it becomes a draft to review and publish.
    const saved: { id: string; name: string; version: number }[] = await scoped(
      db,
      who,
      listSkills,
    );
    const skill = requestedSkill(objective, saved);
    if (skill)
      return scoped(db, who, async (tx) => {
        const [row] = await tx`SELECT definition FROM workflow_skill_versions
          WHERE skill_id=${skill.id} AND version=${skill.version}`;
        const definition = fromJson<Definition>(row.definition);
        return json("ok", 200, {
          name: skill.name,
          definition: {
            ...bindSkillMemory(definition, skill.id),
            skills: [
              ...(definition.skills ?? []).filter((ref) => ref.id !== skill.id),
              { id: skill.id, version: skill.version },
            ],
          },
          skillId: skill.id,
        });
      });
  }
  const message = shown
    ? `The request lists steps a person performed${image ? ", with numbered screenshots of them" : ""}. Add to your JSON "observed":[ids of nodes that correspond to a shown step]. Every other node is your own inference. Never copy passwords, codes, keys or card numbers from a screenshot.\n\nSteps:\n${objective}`
    : current
      ? `Change this workflow:\n${JSON.stringify(current)}\n\nRequest: ${objective}`
      : objective;
  const made = await propose(db, who, tier, call, message, image as ImageInput | undefined);
  if (made.response) return made.response;
  const { proposal, corrected } = made;
  const definition = proposal.definition;
  const observed: unknown[] = Array.isArray(proposal.observed) ? proposal.observed : [];
  // Only examples that already pass are offered as the skill's tests.
  const offered = parseExamples(proposal.examples ?? []) ?? [];
  const failed = failedExamples(definition, offered);
  const sample = simulate(definition, offered[0]?.input ?? {});
  const needs = await scoped(db, who, async (tx) => {
    const found = analyzeGap(objective, await registry(tx, who.workspace_id));
    // Only new requests wait; a change to an open draft is not a request of its own.
    if (current === undefined && !shown) await trackGap(tx, who, objective, found);
    return found;
  });
  return json("ok", 200, {
    name: title(proposal.name) ?? objective.slice(0, 120),
    definition,
    review: {
      manifest: describeSkill(definition),
      assurance: assurance(definition, offered.length - failed.length),
      needs,
      corrected,
      examples: offered.filter((e) => !failed.includes(e.name)),
      dryRun: { outcome: sample.outcome, steps: sample.trace.length },
      ...(shown
        ? { inferred: definition.nodes.map((n) => n.id).filter((id) => !observed.includes(id)) }
        : {}),
    },
  });
}

/** A proposed next version of a saved skill. It must pass the skill's own tests and may not
 * use any tool the skill does not already use. */
export async function improve(
  db: SQL,
  who: OperationIdentity,
  tier: Tier,
  id: string,
  body: Record<string, unknown>,
  call: Complete,
) {
  const goal = body["goal"] ?? "";
  if (typeof goal !== "string" || goal.length > 500) return json("invalid_request", 400);
  const found = await scoped(db, who, async (tx) => {
    const [row] = await tx`SELECT v.definition,v.examples,v.version FROM workflow_skill_versions v
      JOIN workflow_skills s ON s.id=v.skill_id WHERE s.id=${id} AND s.archived_at IS NULL
      ORDER BY v.version DESC LIMIT 1`;
    return row
      ? {
          version: row.version as number,
          definition: fromJson<Definition>(row.definition),
          examples: fromJson<SkillExample[]>(row.examples),
        }
      : null;
  });
  if (!found) return json("not_found", 404);
  const made = await propose(
    db,
    who,
    tier,
    call,
    `Improve this workflow without adding tools. ${goal ? "Goal: " + goal : "Make its instructions clearer and more reliable."}\n${JSON.stringify(found.definition)}`,
  );
  if (made.response) return made.response;
  const definition: Definition = { ...made.proposal.definition, trigger: { type: "manual" } };
  const after = describeSkill(definition);
  const violations = improvementProblems(found.definition, definition);
  if (violations.length) return json("new_permissions_required", 409, { violations });
  const failed = failedExamples(definition, found.examples);
  if (failed.length) return json("skill_tests_failed", 409, { failed });
  const regressions = regressionChanges(found.definition, definition);
  if (regressions.length) return json("skill_tests_failed", 409, { failed: regressions });
  return json("ok", 200, {
    definition,
    changes: diff(found.definition, definition),
    manifest: after,
    testsPassed: found.examples.length,
    basedOn: found.version,
    assurance: assurance(definition, found.examples.length),
  });
}
