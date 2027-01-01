import type { SQL } from "bun";
import { validDocumentContext } from "../../src/domain/document-context";
import { scoped } from "./gateway";
import { intelligence } from "./intelligence";
import type { OperationIdentity } from "./operations";
import { lockWorkspace } from "./studio-policy";

const validId = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const scopeAllowed = (tier: string, scope: unknown) =>
  scope === "personal" || (scope === "business" && tier !== "essential");

async function detail(tx: SQL, id: string, scope: string, native = false) {
  const [conversation] =
    await tx`SELECT id,title,scope,updated_at FROM chat_conversations WHERE id=${id} AND scope=${scope}`;
  if (!conversation) return null;
  const turns = native
    ? (
        await tx`SELECT request_id,question,answer,created_at FROM chat_turns WHERE conversation_id=${id} ORDER BY created_at DESC,request_id DESC LIMIT 5`
      ).reverse()
    : await tx`SELECT request_id,question,answer,created_at FROM chat_turns WHERE conversation_id=${id} ORDER BY created_at,request_id`;
  return { ...conversation, turns };
}

/** Authenticated, text-only history. The only model execution path remains intelligence(). */
export async function conversations(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
  infer = intelligence,
  nativeAccess?: (tx: SQL) => Promise<boolean>,
): Promise<Response | null> {
  if (path !== "/v1/conversations" && path !== "/v1/conversations/send") return null;
  const url = new URL(req.url);
  if (path === "/v1/conversations" && (req.method === "GET" || req.method === "DELETE")) {
    const input = req.method === "DELETE" ? await req.json().catch(() => null) : null;
    const id = input?.id ?? url.searchParams.get("id");
    const scope = input?.scope ?? url.searchParams.get("scope");
    return scoped(db, who, async (tx) => {
      const w = await lockWorkspace(tx, who);
      if (!w?.tier || (scope !== null && !scopeAllowed(w.tier, scope)))
        return json("not_authorized", 403);
      if (nativeAccess && (w.paused || scope !== "personal" || !(await nativeAccess(tx))))
        return json("not_authorized", 403);
      if (req.method === "DELETE") {
        if (nativeAccess) return json("not_authorized", 403);
        if (!validId(id) || !scope) return json("invalid_id", 400);
        const [row] =
          await tx`DELETE FROM chat_conversations WHERE id=${id} AND scope=${scope} RETURNING id`;
        return row ? json("deleted") : json("not_found", 404);
      }
      if (id !== null) {
        if (!validId(id) || !scope) return json("invalid_id", 400);
        const row = await detail(tx, id, scope, !!nativeAccess);
        return row ? json("ok", 200, { conversation: row }) : json("not_found", 404);
      }
      if (nativeAccess) {
        const rows =
          await tx`SELECT id,title,scope,updated_at FROM chat_conversations WHERE scope='personal' ORDER BY updated_at DESC,id LIMIT 20`;
        return json("ok", 200, { conversations: rows });
      }
      const rows = await tx`SELECT c.id,c.title,c.scope,c.updated_at,
        (SELECT jsonb_build_array(jsonb_build_object('request_id',t.request_id,'question',t.question,'answer',NULL::text,'created_at',t.created_at))
         FROM chat_turns t WHERE t.conversation_id=c.id ORDER BY t.created_at DESC,t.request_id DESC LIMIT 1) AS turns
        FROM chat_conversations c WHERE (c.scope='personal' OR ${w.tier} <> 'essential') AND (${scope}::text IS NULL OR c.scope=${scope})
        ORDER BY c.updated_at DESC,c.id LIMIT 100`;
      return json("ok", 200, { conversations: rows });
    });
  }
  if (path !== "/v1/conversations/send" || req.method !== "POST")
    return json("method_not_allowed", 405);
  const input = await req.json().catch(() => null);
  const { requestId, conversationId, scope, prompt } = input ?? {};
  if (
    !validId(requestId) ||
    !validId(conversationId) ||
    typeof prompt !== "string" ||
    !prompt.trim() ||
    prompt.length > 6000
  )
    return json("invalid_prompt", 400);
  // Only an explicitly reviewed native attachment may enter the existing untrusted context path.
  const documentText = input?.documentText ?? "";
  if (
    !validDocumentContext(documentText) ||
    (documentText && (!nativeAccess || input.documentConsent !== true))
  )
    return json("invalid_document", 400);
  const reserved = await scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w?.tier || w.paused || !scopeAllowed(w.tier, scope))
      return { status: 403, code: "not_authorized" };
    if (nativeAccess && (scope !== "personal" || !(await nativeAccess(tx))))
      return { status: 403, code: "not_authorized" };
    // Refuse a replay before anything is written, or it leaves an empty conversation behind.
    const [duplicate] = await tx`SELECT request_id FROM chat_turns WHERE request_id=${requestId}`;
    if (duplicate) return { status: 409, code: "duplicate_request" };
    const [existing] = await tx`SELECT id,scope FROM chat_conversations WHERE id=${conversationId}`;
    if (existing && existing.scope !== scope) return { status: 404, code: "not_found" };
    if (!existing) {
      const [count] = await tx`SELECT count(*)::int AS n FROM chat_conversations`;
      if (count.n >= 100) return { status: 409, code: "conversation_limit" };
      const [created] =
        await tx`INSERT INTO chat_conversations(id,customer_id,workspace_id,scope,title)
        VALUES(${conversationId},${who.customer_id},${who.workspace_id},${scope},${prompt.slice(0, 48)}) ON CONFLICT DO NOTHING RETURNING id`;
      if (!created) return { status: 404, code: "not_found" };
    }
    const [count] =
      await tx`SELECT count(*)::int AS n FROM chat_turns WHERE conversation_id=${conversationId}`;
    if (count.n >= 100) return { status: 409, code: "conversation_turn_limit" };
    const [pending] =
      await tx`SELECT request_id FROM chat_turns WHERE conversation_id=${conversationId} AND status='pending' AND created_at>now()-interval '5 minutes'`;
    if (pending) return { status: 409, code: "conversation_busy" };
    const recent =
      await tx`SELECT question,left(answer,2000) AS answer FROM chat_turns WHERE conversation_id=${conversationId} AND status='completed' ORDER BY created_at DESC,request_id DESC LIMIT 4`;
    await tx`INSERT INTO chat_turns(request_id,conversation_id,customer_id,workspace_id,question)
      VALUES(${requestId},${conversationId},${who.customer_id},${who.workspace_id},${prompt})`;
    await tx`UPDATE chat_conversations SET updated_at=now() WHERE id=${conversationId}`;
    return { status: 200, code: "ok", history: recent.reverse() };
  });
  if (reserved.status !== 200) return json(reserved.code, reserved.status);
  let reply: Response | null = null;
  let answer: string | null = null;
  try {
    reply = await infer(
      db,
      new Request("https://internal.invalid/v1/intelligence/chat", {
        method: "POST",
        body: JSON.stringify({ requestId, prompt, history: reserved.history, documentText }),
      }),
      who,
      "/v1/intelligence/chat",
    );
    if (reply?.ok) {
      const result = await reply.clone().json();
      if (typeof result.text === "string" && result.text.trim())
        answer = result.text.slice(0, 12000);
    }
  } catch {
    /* Ambiguous execution never retries automatically. */
  }
  const saved = await scoped(db, who, async (tx) => {
    const w = nativeAccess ? await lockWorkspace(tx, who) : null;
    const canRead = !nativeAccess || (!!w?.tier && !w.paused && (await nativeAccess(tx)));
    await tx`UPDATE chat_turns SET answer=${answer},status=${answer === null ? "failed" : "completed"} WHERE request_id=${requestId} AND status='pending'`;
    await tx`UPDATE chat_conversations SET updated_at=now() WHERE id=${conversationId}`;
    if (!canRead) return null;
    return detail(tx, conversationId, scope, !!nativeAccess);
  });
  if (!saved) return json(nativeAccess ? "not_authorized" : "not_found", nativeAccess ? 403 : 404);
  if (answer === null) return reply && !reply.ok ? reply : json("inference_failed", 503);
  return json("ok", 200, { conversation: saved });
}
