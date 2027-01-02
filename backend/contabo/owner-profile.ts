import type { SQL } from "bun";
import { scoped } from "./gateway";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

export const ownerProfile = (db: SQL, who: OperationIdentity): Promise<string> =>
  scoped(db, who, async (tx) => {
    const [row] = await tx`SELECT content FROM owner_profiles`;
    return (row?.content as string | undefined) ?? "";
  });

/** Saving an empty text removes what was stored. */
export async function profileRoute(db: SQL, req: Request, who: OperationIdentity, path: string) {
  if (path !== "/v1/intelligence/profile") return null;
  if (req.method === "GET") return json("ok", 200, { content: await ownerProfile(db, who) });
  if (req.method !== "POST") return json("not_found", 404);
  const content = (await req.json().catch(() => null))?.content;
  if (typeof content !== "string" || content.length > 2000) return json("invalid_profile", 400);
  await scoped(db, who, async (tx) => {
    if (!content.trim()) await tx`DELETE FROM owner_profiles`;
    else
      await tx`INSERT INTO owner_profiles(workspace_id,customer_id,content)
        VALUES(${who.workspace_id},${who.customer_id},${content.trim()})
        ON CONFLICT(workspace_id) DO UPDATE SET content=EXCLUDED.content,updated_at=now()`;
  });
  return json("saved");
}
