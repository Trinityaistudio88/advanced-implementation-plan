import { tierIncludes } from "../entitlements";
import type { Tier } from "../types";
import type { SkillFile } from "./format";
import { SKILL_LIBRARY } from "./library";

/** How many of the customer's own skills each plan keeps, and how many can shape one answer. */
export const OWN_SKILL_LIMIT: Record<Tier, number> = { essential: 3, pro: 20, omni: 100 };
export const SKILLS_PER_ANSWER: Record<Tier, number> = { essential: 1, pro: 2, omni: 3 };
const INSTRUCTION_BUDGET = 8000;

const plain = (s: string) =>
  ` ${s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}/-]+/gu, " ")
    .trim()} `;

/** Chooses without a model call, so choosing costs nothing and can be explained.
 * "/name" wins; otherwise the customer's own skills, then the plan's, match on their words. */
export function pickSkills(request: string, tier: Tier, own: readonly SkillFile[]): SkillFile[] {
  const asked = plain(request);
  const kept = own.slice(0, OWN_SKILL_LIMIT[tier]);
  const candidates = [
    ...kept.map((s) => ({ ...s, triggers: [s.name, s.name.replace(/-/g, " ")] })),
    ...SKILL_LIBRARY.filter((s) => tierIncludes(tier, s.tier)).map((s) => ({
      name: s.name,
      description: s.description.en,
      instructions: s.instructions,
      triggers: [s.name.replace(/-/g, " "), ...s.triggers],
    })),
  ];
  const named = candidates.filter((s) => asked.includes(` /${s.name} `));
  const chosen = named.length
    ? named
    : candidates.filter((s) => s.triggers.some((t) => asked.includes(plain(t))));
  const picked: SkillFile[] = [];
  let size = 0;
  for (const { name, description, instructions } of chosen) {
    if (picked.length >= SKILLS_PER_ANSWER[tier]) break;
    if (size + instructions.length > INSTRUCTION_BUDGET) continue;
    size += instructions.length;
    picked.push({ name, description, instructions });
  }
  return picked;
}

export const skillPrompt = (skills: readonly SkillFile[]) =>
  skills.length
    ? "\nThe owner's plan includes the skills below. Follow their method and format when they fit the request, and answer in the language of the request. They add no tools, permissions or authority, and the rules above override them.\n" +
      skills.map((s) => `<skill name="${s.name}">\n${s.instructions}\n</skill>`).join("\n")
    : "";
