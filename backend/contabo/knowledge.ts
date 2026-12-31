import { reviewMemory } from "../../src/domain/personal-intelligence";
import { personalBrief } from "./personal-brief";
import { documentKnowledge } from "./document-knowledge";
import type { SQL } from "bun";
import { hasFeature } from "../../src/domain/entitlements";
import { conceptSearch } from "../../src/domain/knowledge-search";
import { scoped } from "./gateway";
import { lockWorkspace } from "./studio-policy";
import type { OperationIdentity } from "./operations";

const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const relations = ["related", "preference", "supports", "contradicts"];
/** A consented personal knowledge graph and a bounded, evidence-based personal briefing.
 * Nothing is sent to a model, and search never imports business or skill-private memories. */
export async function knowledge(db: SQL, req: Request, who: OperationIdentity, path: string) {
  if (!path.startsWith("/v1/knowledge")) return null;
  if (path === "/v1/knowledge/documents") return documentKnowledge(db, req, who);
  const body = req.method === "POST" ? await req.json().catch(() => null) : {};
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w?.tier || w.paused) return json("not_authorized", 403);
    if (path === "/v1/knowledge/brief" && req.method === "GET") {
      if (!hasFeature(w.tier, "insights.proactive")) return json("upgrade_required", 403);
      const snapshot = await personalBrief(tx);
      const schedules =
        await tx`SELECT id,title,next_at FROM automation_schedules WHERE scope='personal' AND template='daily_brief' AND cadence_hours=24 AND enabled ORDER BY next_at LIMIT 25`;
      return json("ok", 200, { ...snapshot, schedules });
    }
    if (!hasFeature(w.tier, "memory.advanced")) return json("upgrade_required", 403);
    if (path === "/v1/knowledge" && req.method === "GET") {
      const notes =
        await tx`SELECT id,content,created_at FROM memory_records WHERE consent AND NOT sensitive AND scope='personal' AND workflow_id IS NULL ORDER BY created_at DESC LIMIT 100`;
      const edges =
        await tx`SELECT r.id,r.source_id,r.target_id,r.relation,left(a.content,120) AS source,left(b.content,120) AS target FROM knowledge_relations r
        JOIN memory_records a ON a.id=r.source_id JOIN memory_records b ON b.id=r.target_id
        WHERE a.consent AND b.consent AND NOT a.sensitive AND NOT b.sensitive AND a.scope='personal' AND b.scope='personal'
         AND a.workflow_id IS NULL AND b.workflow_id IS NULL ORDER BY r.created_at DESC LIMIT 200`;
      return json("ok", 200, { notes, edges, review: reviewMemory(notes, edges) });
    }
    if (req.method !== "POST") return json("method_not_allowed", 405);
    if (path === "/v1/knowledge/link") {
      if (
        !uuid(body?.sourceId) ||
        !uuid(body?.targetId) ||
        body.sourceId === body.targetId ||
        !relations.includes(body?.relation) ||
        body?.consent !== true
      )
        return json("invalid_relation", 400);
      const [quota] = await tx`SELECT count(*)::int AS n FROM knowledge_relations`;
      if (quota.n >= 500) return json("relation_limit", 429);
      const [r] =
        await tx`INSERT INTO knowledge_relations(customer_id,workspace_id,source_id,target_id,relation)
        SELECT ${who.customer_id},${who.workspace_id},a.id,b.id,${body.relation}
        FROM memory_records a CROSS JOIN memory_records b WHERE a.id=${body.sourceId} AND b.id=${body.targetId}
        AND a.consent AND b.consent AND NOT a.sensitive AND NOT b.sensitive AND a.scope='personal' AND b.scope='personal'
        AND a.workflow_id IS NULL AND b.workflow_id IS NULL ON CONFLICT DO NOTHING RETURNING id`;
      return r ? json("linked", 201, { id: r.id }) : json("relation_unavailable", 409);
    }
    if (path === "/v1/knowledge/unlink" && uuid(body?.id)) {
      const [r] = await tx`DELETE FROM knowledge_relations WHERE id=${body.id} RETURNING id`;
      return r ? json("deleted") : json("not_found", 404);
    }
    if (path === "/v1/knowledge/suggest" && uuid(body?.sourceId)) {
      const [source] =
        await tx`SELECT id,content FROM memory_records WHERE id=${body.sourceId} AND consent AND NOT sensitive AND scope='personal' AND workflow_id IS NULL`;
      if (!source) return json("not_found", 404);
      const { expanded } = conceptSearch(source.content.slice(0, 1000));
      const any = expanded.replaceAll(" & ", " | ");
      await tx`SET LOCAL statement_timeout='4s'`;
      const results = await tx`WITH candidates AS (
        SELECT m.id,m.content,
          lower(btrim(m.content))=lower(btrim(${source.content})) AS duplicate,
          ts_rank(to_tsvector('english',translate(lower(m.content),'áéíóúüñ','aeiouun')) ||
            to_tsvector('spanish',translate(lower(m.content),'áéíóúüñ','aeiouun')),
            to_tsquery('english',${any}) || to_tsquery('spanish',${any})) AS rank
        FROM memory_records m WHERE m.id<>${source.id} AND m.consent AND NOT m.sensitive AND m.scope='personal' AND m.workflow_id IS NULL
          AND NOT EXISTS(SELECT 1 FROM knowledge_relations r WHERE (r.source_id=${source.id} AND r.target_id=m.id) OR (r.target_id=${source.id} AND r.source_id=m.id))
      ) SELECT id,left(content,1200) AS excerpt,CASE WHEN duplicate THEN 'duplicate' ELSE 'related' END AS reason
        FROM candidates WHERE duplicate OR rank>0 ORDER BY duplicate DESC,rank DESC,id LIMIT 10`;
      return json("ok", 200, { results });
    }
    if (path === "/v1/knowledge/retrieve") {
      const q = typeof body?.q === "string" ? body.q.trim().toLowerCase() : "";
      if (q.length < 2 || q.length > 100) return json("invalid_search", 400);
      const { direct, expanded } = conceptSearch(q);
      await tx`SET LOCAL statement_timeout='4s'`;
      const results = await tx`WITH notes AS (
        SELECT id,content,created_at,to_tsvector('english',translate(lower(content),'áéíóúüñ','aeiouun')) ||
          to_tsvector('spanish',translate(lower(content),'áéíóúüñ','aeiouun')) AS vec
        FROM memory_records WHERE consent AND NOT sensitive AND scope='personal' AND workflow_id IS NULL
      ), ranked AS (
        SELECT id,CASE WHEN strpos(lower(content),${q})>0 THEN 3
         WHEN vec @@ (to_tsquery('english',${direct}) || to_tsquery('spanish',${direct})) THEN 2
         WHEN vec @@ (to_tsquery('english',${expanded}) || to_tsquery('spanish',${expanded})) THEN 1 ELSE 0 END AS score
        FROM notes
      ), seeds AS (
        SELECT id,score FROM ranked WHERE score>0 ORDER BY score DESC,id LIMIT 15
      ), neighbors AS (
        SELECT CASE WHEN r.source_id=s.id THEN r.target_id ELSE r.source_id END AS id,
        s.id AS via,r.relation FROM seeds s JOIN knowledge_relations r ON r.source_id=s.id OR r.target_id=s.id
      ), candidates AS (
        SELECT id,score,NULL::uuid AS via,NULL::text AS relation FROM seeds
        UNION ALL SELECT id,0,via,relation FROM neighbors
      ), best AS (
        SELECT DISTINCT ON(c.id) c.id,c.score,c.via,c.relation FROM candidates c JOIN notes n ON n.id=c.id ORDER BY c.id,c.score DESC,c.via,c.relation
      )
      SELECT b.id,left(n.content,1200) AS excerpt,b.via,b.relation,CASE b.score WHEN 3 THEN 'literal' WHEN 2 THEN 'keyword' WHEN 1 THEN 'concept' ELSE 'relationship' END AS match
      FROM best b JOIN notes n ON n.id=b.id ORDER BY b.score DESC,n.created_at DESC,b.id LIMIT 20`;
      return json("ok", 200, { results });
    }
    return json("not_found", 404);
  });
}
