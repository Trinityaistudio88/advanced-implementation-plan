import type { SQL } from "bun";
import type { OperationIdentity } from "./operations";
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function validMemorySelection(ids: unknown): ids is string[] {
  return (
    Array.isArray(ids) && ids.length <= 5 && ids.every(uuid) && new Set(ids).size === ids.length
  );
}
/** Explicit per-request selection, only consented nonsensitive personal memory. RLS and
 * the locked workspace authorization apply even if a malicious client supplies foreign IDs. */
export async function selectedMemory(db: SQL, who: OperationIdentity, ids: string[]) {
  if (!validMemorySelection(ids)) return null;
  const result = await db.begin(async (tx) => {
    const [w] =
      await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
    if (!w?.tier || w.paused) return null;
    await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
    const context: { id: string; content: string }[] = [];
    for (const id of ids) {
      const [r] =
        await tx`SELECT id,content FROM memory_records WHERE id=${id} AND consent AND NOT sensitive AND scope='personal' AND workflow_id IS NULL`;
      if (!r) return null;
      context.push({ id: r.id, content: r.content });
    }
    if (context.reduce((n, r) => n + r.content.length, 0) > 10000) return null;
    return { context };
  });
  return result?.context ?? null;
}

/** Literal, case-insensitive match over nonsensitive memory. Call inside the tenant scope. */
/** Notes scoped to one automation are invisible to everything else that searches memory. */
export async function searchMemory(tx: SQL, query: string, workflowId: string | null = null) {
  if (!query.trim()) return [] as string[];
  const rows = await tx`SELECT content FROM memory_records
    WHERE consent AND NOT sensitive AND scope='personal' AND workflow_id IS NOT DISTINCT FROM ${workflowId}
    AND position(lower(${query.trim()}) in lower(content))>0
    ORDER BY created_at DESC LIMIT 5`;
  return rows.map((r: { content: string }) => r.content);
}

/** Keeps a note the owner wrote or saw. Saving the same text again changes nothing. */
export async function remember(
  tx: SQL,
  who: OperationIdentity,
  content: string,
  workflowId: string | null = null,
) {
  await tx`INSERT INTO memory_records(customer_id,workspace_id,content,consent,workflow_id)
    SELECT ${who.customer_id},${who.workspace_id},${content},true,${workflowId}
    WHERE NOT EXISTS(SELECT 1 FROM memory_records WHERE content=${content}
      AND workflow_id IS NOT DISTINCT FROM ${workflowId})`;
}
