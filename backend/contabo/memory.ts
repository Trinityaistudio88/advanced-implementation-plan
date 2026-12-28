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
 * workspace identity apply even if a malicious client supplies foreign IDs. Inference reservation
 * independently rechecks active authorization under lock before sending context. */
export async function selectedMemory(db: SQL, who: OperationIdentity, ids: string[]) {
  if (!validMemorySelection(ids)) return null;
  const [workspace] =
    await db`SELECT customer_id,tier,paused FROM workspaces WHERE id=${who.workspace_id}`;
  if (!workspace?.tier || workspace.paused || workspace.customer_id !== who.customer_id)
    return null;
  if (ids.length === 0) return [];
  let selected: { id: string; content: string }[] | null = null;
  await db.begin(async (tx) => {
    await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
    const context: { id: string; content: string }[] = [];
    for (const id of ids) {
      const [r] =
        await tx`SELECT id,content FROM memory_records WHERE id=${id} AND consent AND NOT sensitive AND scope='personal'`;
      if (!r) return null;
      context.push({ id: r.id, content: r.content });
    }
    if (context.reduce((n, r) => n + r.content.length, 0) > 10000) return null;
    selected = context;
  });
  return selected;
}
