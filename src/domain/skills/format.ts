/** Claude-style skill files: a SKILL.md with a name, a description and written instructions.
 * They are text only. A skill can shape an answer; it can never grant a tool or a permission. */
export const SKILL_FILE_LIMITS = { name: 64, description: 1024, instructions: 6000 } as const;

export interface SkillFile {
  name: string;
  description: string;
  instructions: string;
}

export type SkillFileResult =
  | { ok: true; skill: SkillFile; ignored: string[] }
  | {
      ok: false;
      error: "invalid_skill_file" | "invalid_name" | "invalid_description" | "invalid_instructions";
    };

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseSkillFile(text: unknown): SkillFileResult {
  const fail = (error: Extract<SkillFileResult, { ok: false }>["error"]) =>
    ({ ok: false, error }) as const;
  if (typeof text !== "string" || text.length > SKILL_FILE_LIMITS.instructions + 4000)
    return fail("invalid_skill_file");
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text.trimStart());
  if (!match) return fail("invalid_skill_file");
  const fields: Record<string, string> = {};
  const ignored: string[] = [];
  let key = "";
  for (const line of match[1]!.split(/\r?\n/)) {
    const entry = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (entry) {
      key = entry[1]!;
      // "allowed-tools", "license" and the like are legal in other apps and mean nothing here.
      if (key !== "name" && key !== "description") ignored.push(key);
      const value = entry[2]!.trim().replace(/^[>|]-?$/, "");
      fields[key] = value.replace(/^(["'])(.*)\1$/, "$2");
    } else if (key && /^\s+\S/.test(line)) {
      fields[key] = `${fields[key]} ${line.trim()}`.trim();
    }
  }
  const name = fields["name"] ?? "";
  const description = fields["description"] ?? "";
  const instructions = match[2]!.trim();
  if (!NAME.test(name) || name.length > SKILL_FILE_LIMITS.name) return fail("invalid_name");
  if (!description || description.length > SKILL_FILE_LIMITS.description)
    return fail("invalid_description");
  if (!instructions || instructions.length > SKILL_FILE_LIMITS.instructions)
    return fail("invalid_instructions");
  return { ok: true, skill: { name, description, instructions }, ignored };
}

export const toSkillFile = (s: SkillFile) =>
  `---\nname: ${s.name}\ndescription: ${s.description}\n---\n\n${s.instructions}\n`;
