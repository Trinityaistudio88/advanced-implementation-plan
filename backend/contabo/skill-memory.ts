import type { SQL } from "bun";
import type { Definition, WorkflowNode } from "../../src/domain/workflow/graph";
import { sha256 } from "./action-engine";
import type { OperationIdentity } from "./operations";

/** Bind an unbound, private memory node when the skill is inserted or activated by name. */
export function bindSkillMemory(d: Definition, skillId: string): Definition {
  return {
    ...d,
    nodes: d.nodes.map((n) =>
      n.config["scope"] === "skill" && ["recall", "remember"].includes(n.type)
        ? { ...n, config: { ...n.config, skillId } }
        : n,
    ),
  };
}

export function skillMemoryKey(d: Definition, n: WorkflowNode): string | null {
  const id = n.config["skillId"];
  return n.config["scope"] === "skill" &&
    typeof id === "string" &&
    d.skills?.some((s) => s.id === id)
    ? id
    : null;
}

export async function activeSkill(tx: SQL, id: string) {
  const [row] = await tx`SELECT s.id FROM workflow_skills s LEFT JOIN plugins p ON p.id=s.plugin_id
    WHERE s.id::text=${id} AND s.archived_at IS NULL AND (s.plugin_id IS NULL OR p.enabled)`;
  return !!row;
}

export async function recallSkill(tx: SQL, id: string, query: string) {
  if (!(await activeSkill(tx, id))) return null;
  if (!query.trim()) return [];
  const rows = await tx`SELECT content FROM workflow_skill_memory WHERE skill_id=${id}
    AND position(lower(${query.trim()}) in lower(content))>0 ORDER BY created_at DESC LIMIT 5`;
  return rows.map((r: { content: string }) => r.content);
}

export async function saveSkillMemory(
  tx: SQL,
  who: OperationIdentity,
  id: string,
  content: string,
) {
  if (!(await activeSkill(tx, id)) || !content.trim() || content.length > 4000) return false;
  const [count] =
    await tx`SELECT count(*)::int AS n FROM workflow_skill_memory WHERE skill_id=${id}`;
  if (count.n >= 100) return false;
  await tx`INSERT INTO workflow_skill_memory(skill_id,customer_id,workspace_id,content,content_digest)
    VALUES(${id},${who.customer_id},${who.workspace_id},${content},${sha256(content)})
    ON CONFLICT(skill_id,content_digest) DO NOTHING`;
  return true;
}
