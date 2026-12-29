/** Read-only composition of the capability registry, plus two analyses that change nothing. */
import type { SQL } from "bun";
import { canStartHermes } from "./hermes";
import { CONNECTORS, isProvider, type Connector } from "../../src/domain/actions/connectors";
import { mcpRisk, TOOLS } from "../../src/domain/actions/registry";
import { CATALOG } from "../../src/domain/capabilities/catalog";
import {
  analyzeGap,
  discover,
  statusOf,
  usable,
  type Capability,
} from "../../src/domain/capabilities/registry";
import {
  assessRepository,
  dependencyVersions,
  repositorySlug,
} from "../../src/domain/capabilities/repository";
import { SCAN_LIMITS, scanSource, sourceFiles } from "../../src/domain/capabilities/source-scan";
import type { Definition } from "../../src/domain/workflow/graph";
import { describeSkill } from "../../src/domain/workflow/skill";
import type { StoredTool } from "./action-engine";
import { inferenceConfiguration, scoped } from "./gateway";
import { isBlocked, modelPreferences } from "./model-preferences";
import { pluginSkillRevoked } from "./studio-policy";
import { workerHealth } from "./health";
import type { OperationIdentity } from "./operations";
import { listSkills } from "./studio-skills";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

const base = {
  version: "1",
  inputs: [] as string[],
  outputs: "text",
  auth: "session" as const,
  environments: ["cloud"],
  dependencies: [] as string[],
  cost: "none" as const,
  runs: { succeeded: 0, failed: 0 },
  risk: 1,
  installed: true,
  connected: true,
  authorized: true,
  operational: true,
  lastSuccess: null as string | null,
  fallbacks: [] as string[],
};

export async function registry(tx: SQL, workspaceId?: string): Promise<Capability[]> {
  const alive = Object.fromEntries(
    (await workerHealth(tx)).map((w: { name: string; alive: boolean }) => [w.name, w.alive]),
  );
  const history = await tx`SELECT COALESCE(input->>'connectionId','') AS connection,
      CASE WHEN input->>'tool' IS NULL THEN tool ELSE input->>'tool' END AS tool,
      count(*) FILTER (WHERE status='completed')::int AS succeeded,
      count(*) FILTER (WHERE status='failed')::int AS failed,
      max(updated_at) FILTER (WHERE status='completed') AS last
    FROM actions WHERE created_at>now()-interval '90 days' GROUP BY 1,2`;
  const past = (connection: string, tool: string) => {
    const h = history.find(
      (r: { connection: string; tool: string }) => r.connection === connection && r.tool === tool,
    );
    return {
      runs: { succeeded: h?.succeeded ?? 0, failed: h?.failed ?? 0 },
      lastSuccess: h?.last ? new Date(h.last).toISOString() : null,
    };
  };
  const [ai] = await tx`SELECT max(created_at) FILTER (WHERE status='settled') AS last,
      count(*) FILTER (WHERE status='settled')::int AS succeeded,
      count(*) FILTER (WHERE status IN ('released','review'))::int AS failed
    FROM inference_runs WHERE created_at>now()-interval '30 days'`;

  // Studio and its specialist agents call complete() without a model id by default.
  // A BYOK credential alone does not provide that default route.
  const preferences = await modelPreferences(tx);
  const modelReady = (inferenceConfiguration()?.models ?? []).some(
    (model) => !isBlocked(model, preferences.blocked),
  );

  const list: Capability[] = [
    {
      ...base,
      id: "native:ai",
      name: "AI model",
      description: "Reason, write and draft strategy with the model you have configured",
      category: "native",
      provider: "Trinity",
      permissions: "Uses your configured AI provider",
      cost: "model_tokens",
      connected: modelReady,
      runs: { succeeded: ai.succeeded, failed: ai.failed },
      lastSuccess: ai.last ? new Date(ai.last).toISOString() : null,
    },
    {
      ...base,
      id: "native:memory",
      name: "Memory",
      description: "Remember and recall what you save",
      category: "native",
      provider: "Trinity",
      permissions: "Your own saved memory",
    },
    ...(["browser.read", "browser.act"] as const).map((id) => ({
      ...base,
      ...past("", id),
      id: "native:" + id,
      name: id === "browser.read" ? "Read a web page" : "Fill a web form",
      description: TOOLS[id].capability,
      category: "native" as const,
      provider: "Trinity browser",
      permissions: id === "browser.read" ? "Public pages" : "Each use needs your approval",
      risk: TOOLS[id].risk,
      operational: !!alive["action"],
    })),
  ];

  const connections =
    await tx`SELECT id,kind,name,url,status,tools FROM mcp_connections ORDER BY created_at`;
  for (const c of connections) {
    for (const t of fromJson<StoredTool[]>(c.tools)) {
      list.push({
        ...base,
        ...past(c.id, t.name),
        id: `${c.kind === "mcp" ? "mcp" : "app"}:${c.id}:${t.name}`,
        name: `${c.name}: ${t.name}`,
        description: t.description,
        category: c.kind === "mcp" ? "mcp" : "app",
        provider: isProvider(c.kind)
          ? (CONNECTORS as unknown as Record<string, Connector>)[c.kind]!.label
          : c.kind === "hermes"
            ? "Hermes Agent"
            : c.name,
        auth: c.kind === "google" ? "oauth" : "token",
        permissions: t.mode === "read" ? "Read only" : "Can change data; approval rules apply",
        cost: "provider_billed",
        risk: mcpRisk(t),
        connected: c.status === "ready",
        authorized: t.enabled,
        operational:
          !!alive["action"] &&
          (c.kind !== "hermes" || t.name !== "start" || canStartHermes(workspaceId, c.url)),
      });
    }
  }
  // Connectors that exist but are not connected are listed as exactly that.
  for (const [id, connector] of Object.entries(
    CONNECTORS as unknown as Record<string, Connector>,
  )) {
    if (connections.some((c: { kind: string }) => c.kind === id && isProvider(id))) continue;
    for (const [name, op] of Object.entries(connector.operations))
      list.push({
        ...base,
        id: `app:${id}:${name}`,
        name: `${connector.label}: ${name}`,
        description: op.description,
        category: "app",
        provider: connector.label,
        auth: id === "google" ? "oauth" : "token",
        inputs: [...op.required],
        permissions: op.effect === "read" ? "Read only" : "Can change data; approval rules apply",
        connected: false,
        authorized: false,
      });
  }

  // Dependencies are evaluated from the actual connection/tool references, not just
  // from the generic app.call or mcp.call names.
  const requirements = (m: ReturnType<typeof describeSkill>) => [
    ...(m.modelSteps ? ["native:ai"] : []),
    ...m.actions.map((a) =>
      a.tool === "app.call" || a.tool === "mcp.call"
        ? `${a.tool === "mcp.call" ? "mcp" : "app"}:${a.input["connectionId"]}:${a.input["tool"]}`
        : "native:" + a.tool,
    ),
    ...m.workflows.map((w) => "workflow:" + w),
  ];
  for (const s of await listSkills(tx)) {
    const m = s.manifest;
    list.push({
      ...base,
      id: "skill:" + s.id,
      name: s.name,
      description: s.description,
      category: "skill",
      version: String(s.version),
      provider: "You",
      inputs: m.inputs,
      permissions: m.tools.join(", ") || "No external tools",
      dependencies: requirements(m),
      operational: !!alive["scheduler"],
      cost: m.modelSteps ? "model_tokens" : "none",
      risk: m.risk,
    });
  }

  const flows = await tx`SELECT w.id,w.name,w.enabled,w.suspended_at,w.active_version,v.definition,
      (SELECT count(*)::int FROM workflow_runs r WHERE r.workflow_id=w.id AND r.status='completed') AS succeeded,
      (SELECT count(*)::int FROM workflow_runs r WHERE r.workflow_id=w.id AND r.status='failed') AS failed,
      (SELECT max(updated_at) FROM workflow_runs r WHERE r.workflow_id=w.id AND r.status='completed') AS last
    FROM workflows w JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.active_version
    WHERE w.archived_at IS NULL`;
  for (const w of flows) {
    const m = describeSkill(fromJson<Definition>(w.definition));
    list.push({
      ...base,
      id: "workflow:" + w.id,
      name: w.name,
      description: "Published automation",
      category: "workflow",
      version: String(w.active_version),
      provider: "You",
      inputs: m.inputs,
      permissions: m.tools.join(", ") || "No external tools",
      cost: m.modelSteps ? "model_tokens" : "none",
      risk: m.risk,
      dependencies: requirements(m),
      runs: { succeeded: w.succeeded, failed: w.failed },
      lastSuccess: w.last ? new Date(w.last).toISOString() : null,
      authorized: w.enabled && !w.suspended_at && !(await pluginSkillRevoked(tx, w.definition)),
      operational: !!alive["scheduler"],
    });
  }

  const agents = await tx`SELECT id,name,version,config FROM workforce_agents WHERE NOT archived`;
  for (const a of agents)
    list.push({
      ...base,
      id: "agent:" + a.id,
      name: a.name,
      description: String(
        fromJson<{ role?: string; instructions?: string }>(a.config).role ?? "Specialist",
      ),
      category: "agent",
      version: String(a.version),
      provider: "Agent workforce",
      permissions: "Model use only",
      cost: "model_tokens",
      dependencies: ["native:ai"],
      operational: !!alive["mission"],
    });
  // Resolve transitive dependencies using a bounded monotonic pass. An unavailable
  // dependency can only lower readiness; it can never grant permission.
  const byId = new Map(list.map((c) => [c.id, c]));
  for (let round = 0; round < list.length; round++) {
    let changed = false;
    for (const c of list) {
      if (!c.connected) continue;
      if (c.dependencies.some((id) => !byId.has(id) || !usable(byId.get(id)!))) {
        c.connected = false;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return list;
}

const view = (c: Capability) => ({ ...c, status: statusOf(c) });

/** Reads a public address, or posts JSON to it when a body is given. */
type Get = (url: string, body?: string) => Promise<Response>;
const github: Get = (url, body) =>
  fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "trinity-one",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { method: "POST", body } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });

/** Asks the public OSV database. Only package names and versions leave, and only when the owner
 * asked for this check. A failure is reported as such, never as "no problems". */
async function vulnerabilities(manifest: Parameters<typeof dependencyVersions>[0], get: Get) {
  const { checked, skipped } = dependencyVersions(manifest);
  const report = { checked: checked.length, skipped };
  if (!checked.length) return { ...report, status: "nothing_to_check", affected: [] };
  try {
    const reply = await get(
      "https://api.osv.dev/v1/querybatch",
      JSON.stringify({
        queries: checked.map((d) => ({
          package: { name: d.name, ecosystem: "npm" },
          version: d.version,
        })),
      }),
    );
    const { results } = (await reply.json()) as { results?: { vulns?: { id: string }[] }[] };
    if (!reply.ok || results?.length !== checked.length) throw new Error("unusable_reply");
    const affected = checked.flatMap((d, i) => {
      const ids = (results[i]!.vulns ?? []).map((v) => String(v.id).slice(0, 40));
      return ids.length ? [{ ...d, count: ids.length, ids: ids.slice(0, 5) }] : [];
    });
    return { ...report, status: "checked", affected };
  } catch {
    return { ...report, status: "unavailable", affected: [] };
  }
}

/** Reads a bounded number of source files as text. Nothing is cloned, installed or run. The raw
 * file host is used so one inspection does not use up the small anonymous API allowance. */
async function source(slug: string, get: Get) {
  const unavailable = { status: "unavailable", read: 0, eligible: 0, partial: true, findings: [] };
  try {
    const reply = await get(`https://api.github.com/repos/${slug}/git/trees/HEAD?recursive=1`);
    if (!reply.ok) return unavailable;
    const { tree, truncated } = (await reply.json()) as {
      tree?: { path: string; type: string; size?: number }[];
      truncated?: boolean;
    };
    if (!Array.isArray(tree)) return unavailable;
    const { chosen, eligible } = sourceFiles(
      tree
        .filter((f) => f.type === "blob")
        .map((f) => ({ path: String(f.path), size: Number(f.size) || 0 })),
    );
    const files: { path: string; content: string }[] = [];
    let next = 0;
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        while (next < chosen.length) {
          const path = chosen[next++]!;
          const address = path.split("/").map(encodeURIComponent).join("/");
          try {
            const file = await get(`https://raw.githubusercontent.com/${slug}/HEAD/${address}`);
            if (file.ok)
              files.push({ path, content: (await file.text()).slice(0, SCAN_LIMITS.bytes) });
          } catch {
            // Counted by its absence: the report says how many files were read.
          }
        }
      }),
    );
    if (chosen.length && !files.length) return unavailable;
    files.sort((a, b) => a.path.localeCompare(b.path));
    return {
      status: "scanned",
      read: files.length,
      eligible,
      partial: !!truncated || files.length < eligible,
      findings: scanSource(files),
    };
  } catch {
    return unavailable;
  }
}

/** Public repositories only; the host is fixed and the name is validated, so no other address
 * can be reached through this. */
async function inspect(slug: string, get: Get, audit: boolean, read: boolean) {
  const api = "https://api.github.com/repos/" + slug;
  const meta = await get(api);
  if (!meta.ok)
    return json(meta.status === 404 ? "repository_not_public" : "github_unavailable", 502);
  const m = await meta.json();
  const root = await get(api + "/contents");
  const files: string[] = root.ok
    ? (await root.json()).map((f: { name: string }) => String(f.name)).slice(0, 200)
    : [];
  let manifest = null;
  if (files.includes("package.json")) {
    const file = await get(api + "/contents/package.json");
    if (file.ok)
      try {
        manifest = JSON.parse(Buffer.from((await file.json()).content, "base64").toString());
      } catch {
        manifest = null;
      }
  }
  const facts = {
    name: String(m.full_name),
    license: m.license?.spdx_id && m.license.spdx_id !== "NOASSERTION" ? m.license.spdx_id : null,
    language: m.language ?? null,
    archived: !!m.archived,
    pushedAt: String(m.pushed_at),
    stars: Number(m.stargazers_count) || 0,
    files,
    manifest,
  };
  const { manifest: _raw, files: _files, ...shown } = facts;
  return json("ok", 200, {
    repository: shown,
    assessment: assessRepository(facts),
    ...(audit ? { vulnerabilities: await vulnerabilities(manifest, get) } : {}),
    ...(read ? { source: await source(slug, get) } : {}),
  });
}

export async function capabilities(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
  get: Get = github,
): Promise<Response | null> {
  if (path !== "/v1/capabilities" && !path.startsWith("/v1/capabilities/")) return null;
  if (path === "/v1/capabilities" && req.method === "GET") {
    const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 200);
    return scoped(db, who, async (tx) => {
      const all = await registry(tx, who.workspace_id);
      return json("ok", 200, {
        total: all.length,
        capabilities: discover(all, q, 100).map(view),
        catalog: CATALOG.map((i) => {
          const mine = all.filter((c) =>
            i.how === "app"
              ? c.category === "app" &&
                (i.id === "hermes"
                  ? c.provider === "Hermes Agent"
                  : isProvider(i.id) &&
                    c.provider ===
                      (CONNECTORS as unknown as Record<string, Connector>)[i.id]!.label)
              : c.category === "mcp" && c.provider.toLowerCase().includes(i.id),
          );
          const states = mine.map(statusOf);
          return {
            ...i,
            status: states.includes("verified")
              ? "verified"
              : states.includes("ready")
                ? "connected"
                : states.some((s) => s !== "not_connected")
                  ? "needs_attention"
                  : i.how === "none"
                    ? "unavailable"
                    : "not_connected",
          };
        }),
      });
    });
  }
  if (req.method !== "POST") return json("method_not_allowed", 405);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (path === "/v1/capabilities/analyze") {
    const objective = body?.["objective"];
    if (typeof objective !== "string" || !objective.trim() || objective.length > 2000)
      return json("invalid_request", 400);
    return scoped(db, who, async (tx) => {
      const all = await registry(tx, who.workspace_id);
      const needs = analyzeGap(objective, all);
      const named = new Set(needs.flatMap((n) => n.by));
      return json("ok", 200, {
        needs,
        capabilities: all.filter((c) => named.has(c.id)).map(view),
      });
    });
  }
  if (path === "/v1/capabilities/repository") {
    const slug = repositorySlug(body?.["repository"]);
    if (!slug) return json("invalid_repository", 400);
    // No database transaction is held while waiting on GitHub.
    return inspect(slug, get, body?.["vulnerabilities"] === true, body?.["source"] === true).catch(
      () => json("github_unavailable", 502),
    );
  }
  return json("not_found", 404);
}
