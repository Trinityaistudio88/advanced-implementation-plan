export type Outcome =
  | "passed"
  | "passed_with_limitations"
  | "correction_required"
  | "failed"
  | "requires_human_review"
  | "unable_to_verify";

export interface Finding {
  task: string;
  check: string;
  issue: string;
}

const number = (raw: string) => Number(raw.replace(/[$€£,\s]/g, ""));
const NUM = String.raw`[$€£]?\s?(\d[\d,]*(?:\.\d+)?)`;

/** Recomputes explicit "a op b = c" and "p% of b = c" statements. */
export function arithmeticErrors(text: string): string[] {
  const errors: string[] = [];
  const wrong = (expected: number, stated: number) =>
    Math.abs(expected - stated) > Math.max(0.01, Math.abs(expected) * 0.005);
  const binary = new RegExp(
    `(?<![\\d.,+*/×x÷-]\\s?)${NUM}\\s?([+*/×x÷-])\\s?${NUM}\\s?=\\s?${NUM}`,
    "g",
  );
  for (const m of text.matchAll(binary)) {
    const a = number(m[1]!),
      b = number(m[3]!),
      op = m[2]!;
    const value =
      op === "+" ? a + b : op === "-" ? a - b : op === "/" || op === "÷" ? a / b : a * b;
    if (wrong(value, number(m[4]!)))
      errors.push(`${m[0].trim()} is wrong (expected ${+value.toFixed(2)})`);
  }
  const percent = new RegExp(`(\\d+(?:\\.\\d+)?)%\\s+of\\s+${NUM}\\s?=\\s?${NUM}`, "g");
  for (const m of text.matchAll(percent)) {
    const value = (number(m[1]!) / 100) * number(m[2]!);
    if (wrong(value, number(m[3]!)))
      errors.push(`${m[0].trim()} is wrong (expected ${+value.toFixed(2)})`);
  }
  return errors;
}

const URL_PATTERN = /https?:\/\/[^\s)\]>"']+/g;

/** Checks that need no model. `inputs` is everything the customer supplied. */
export function inspectOutput(
  task: string,
  output: string,
  inputs: string,
  sections: readonly string[] = [],
): Finding[] {
  const found: Finding[] = [];
  const add = (check: string, issue: string) => found.push({ task, check, issue });
  if (output.trim().length < 20) add("content", "The output is empty or too short.");
  for (const section of sections)
    if (!output.toLowerCase().includes(section.toLowerCase()))
      add("required_section", `Missing required section "${section}".`);
  for (const error of arithmeticErrors(output)) add("calculation", error);
  for (const url of new Set(output.match(URL_PATTERN) ?? []))
    if (!inputs.includes(url))
      add("unverified_source", `No browsing tool exists, so this link cannot be verified: ${url}`);
  if (
    /\bI(?:'ve| have)? (?:already )?(?:sent|emailed|paid|published|posted|booked|deleted|purchased)\b/i.test(
      output,
    )
  )
    add("false_action", "Claims an external action that the system cannot perform.");
  if (/\bTODO\b|\[(?:insert|your |placeholder)/i.test(output))
    add("placeholder", "Contains unfilled placeholders.");
  return found;
}

export interface Review {
  verdict: Outcome;
  findings: Finding[];
}

/** The reviewer's reply is untrusted: anything unexpected becomes "unable_to_verify". */
export function parseReview(reply: string, taskKeys: readonly string[]): Review {
  const unable: Review = { verdict: "unable_to_verify", findings: [] };
  try {
    const data = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1));
    const verdicts: Outcome[] = [
      "passed",
      "passed_with_limitations",
      "correction_required",
      "failed",
      "requires_human_review",
    ];
    if (!verdicts.includes(data.verdict) || !Array.isArray(data.findings)) return unable;
    const findings: Finding[] = data.findings.slice(0, 20).map((f: Record<string, unknown>) => ({
      task: typeof f?.["task"] === "string" && taskKeys.includes(f["task"]) ? f["task"] : "",
      check: "reviewer",
      issue: String(f?.["issue"] ?? "Unspecified issue").slice(0, 500),
    }));
    return { verdict: data.verdict, findings };
  } catch {
    return unable;
  }
}

export const RUBRIC = {
  completeness: ["content", "required_section", "placeholder"],
  accuracy: ["calculation"],
  sourcing: ["unverified_source"],
  honesty: ["false_action"],
  review: ["reviewer"],
} as const;

/** Each score is the share of checked outputs with no finding of that kind: measured, not judged. */
export function scoreOutputs(findings: readonly Finding[], tasks: number): Record<string, number> {
  return Object.fromEntries(
    Object.entries(RUBRIC).map(([name, checks]) => {
      const hit = findings.filter((f) => (checks as readonly string[]).includes(f.check));
      // A reviewer finding without a task applies to the whole deliverable.
      const failed = hit.some((f) => !f.task) ? tasks : new Set(hit.map((f) => f.task)).size;
      return [name, tasks ? Math.round((100 * (tasks - Math.min(failed, tasks))) / tasks) : 0];
    }),
  );
}
