import type { SQL } from "bun";
import { parseSkillFile, type SkillFile } from "../../src/domain/skills/format";
import { SKILL_LIBRARY } from "../../src/domain/skills/library";
import { OWN_SKILL_LIMIT } from "../../src/domain/skills/select";
import type { Tier } from "../../src/domain/types";
import { scoped } from "./gateway";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

const list = async (tx: SQL): Promise<SkillFile[]> => [
  ...(await tx`SELECT name,description,instructions FROM instruction_skills ORDER BY created_at,name`),
];

export const ownSkills = (db: SQL, who: OperationIdentity) => scoped(db, who, list);

export async function assistantSkills(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  tier: Tier,
  path: string,
): Promise<Response | null> {
  if (!path.startsWith("/v1/intelligence/skills")) return null;
  if (path === "/v1/intelligence/skills" && req.method === "GET")
    return json("ok", 200, {
      tier,
      limit: OWN_SKILL_LIMIT[tier],
      skills: await ownSkills(db, who),
    });
  if (req.method !== "POST") return json("not_found", 404);
  const body = await req.json().catch(() => null);
  if (path === "/v1/intelligence/skills/delete") {
    const name = body?.name;
    if (typeof name !== "string") return json("invalid_name", 400);
    return scoped(db, who, async (tx) => {
      const [row] = await tx`DELETE FROM instruction_skills WHERE name=${name} RETURNING name`;
      return row ? json("deleted") : json("not_found", 404);
    });
  }
  if (path !== "/v1/intelligence/skills") return json("not_found", 404);
  const parsed = parseSkillFile(body?.file);
  if (!parsed.ok) return json(parsed.error, 400);
  const { name, description, instructions } = parsed.skill;
  if (SKILL_LIBRARY.some((s) => s.name === name)) return json("duplicate_skill_name", 409);
  return scoped(db, who, async (tx) => {
    // Two imports at once must not both pass the count.
    await tx`SELECT id FROM workspaces WHERE id=${who.workspace_id} FOR UPDATE`;
    const saved = await list(tx);
    if (!saved.some((s) => s.name === name) && saved.length >= OWN_SKILL_LIMIT[tier])
      return json("skill_limit", 409);
    await tx`INSERT INTO instruction_skills(customer_id,workspace_id,name,description,instructions)
      VALUES(${who.customer_id},${who.workspace_id},${name},${description},${instructions})
      ON CONFLICT(workspace_id,name) DO UPDATE SET description=EXCLUDED.description,instructions=EXCLUDED.instructions`;
    return json("saved", 201, { name, ignored: parsed.ignored });
  });
}
