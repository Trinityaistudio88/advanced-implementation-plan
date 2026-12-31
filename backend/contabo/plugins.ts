/** Installs declarative skill packages. Skills are written through the skill library's own
 * path, so a package gets the same validation and versioning as a skill saved by hand. */
import type { SQL } from "bun";
import { marketplace, catalogStatus } from "./marketplace";
import type { PackageState } from "../../src/domain/workflow/plugin-dependencies";
import type { PluginManifest } from "../../src/domain/workflow/plugin";
import type { Tier } from "../../src/domain/types";
import { canonical } from "../../src/domain/actions/registry";
import { describeSkill } from "../../src/domain/workflow/skill";
import type { Definition } from "../../src/domain/workflow/graph";
import { dependencyIssues, dependentClosure } from "../../src/domain/workflow/plugin-dependencies";
import { provenance } from "./plugin-provenance";
import { packageStates } from "./plugin-state";
import { CODE_PERMISSION, parsePlugin } from "../../src/domain/workflow/plugin";
import { sha256 } from "./action-engine";
import { scoped } from "./gateway";
import { canExecuteStudio, lockWorkspace } from "./studio-policy";
import type { OperationIdentity } from "./operations";
import { studioSkills } from "./studio-skills";
import { cascade, event, withdraw } from "./studio-lifecycle";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const route = new RegExp(`^/v1/plugins/(${UUID})/(enable|disable|rollback)$`, "i");

/** Bind approval to the exact manifest and current package graph. Any concurrent
 * update, disable or dependency change invalidates the review. */
function reviewDigest(who: OperationIdentity, m: PluginManifest, installed: PackageState[]) {
  const state = installed
    .map((p) => [p.key, p.id, p.version, p.digest, p.enabled, p.trusted])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return sha256(canonical([who.workspace_id, m, state]));
}
function packageReview(
  who: OperationIdentity,
  parsed: Extract<ReturnType<typeof parsePlugin>, { ok: true }>,
  installed: PackageState[],
) {
  const m = parsed.manifest,
    current = installed.find((p) => p.key === m.key);
  const prior = current?.permissions ?? [];
  return {
    reviewDigest: reviewDigest(who, m, installed),
    provenance: provenance(m),
    execution: m.permissions.includes(CODE_PERMISSION) ? "sandboxed_code" : "declarative_only",
    currentVersion: current?.version ?? null,
    permissionsAdded: m.permissions.filter((p) => !prior.includes(p)),
    permissionsRemoved: prior.filter((p) => !m.permissions.includes(p)),
    dependencyIssues: dependencyIssues(
      {
        id: current?.id ?? "",
        key: m.key,
        version: m.version,
        digest: sha256(canonical(m)),
        enabled: true,
        dependencies: m.dependencies ?? [],
      },
      installed,
    ),
    skills: parsed.skills.map((bundle) => {
      const d = bundle.definition as Definition;
      return {
        name: bundle.name,
        manifest: describeSkill(d),
        steps: d.nodes.map((n) => ({ id: n.id, type: n.type, config: n.config })),
        edges: d.edges,
        inputs: d.inputs ?? [],
        onFailure: d.onFailure ?? null,
        dependencies: d.skills ?? [],
      };
    }),
  };
}
/** Thrown so the transaction rolls back: a package installs completely or not at all. */
class Refused extends Error {}

async function activate(tx: SQL, who: OperationIdentity, tier: Tier, id: string, raw: unknown) {
  const parsed = parsePlugin(raw);
  if (!parsed.ok) throw new Refused(parsed.error);
  const kept: string[] = [];
  for (const bundle of parsed.skills) {
    const name = String(bundle.name).trim();
    const [existing] = await tx`SELECT id,plugin_id FROM workflow_skills
      WHERE lower(name)=lower(${name}) AND (archived_at IS NULL OR plugin_id=${id})
      ORDER BY archived_at NULLS FIRST LIMIT 1`;
    // The owner's own skill of the same name is never overwritten.
    if (existing && existing.plugin_id !== id) throw new Refused("skill_name_taken");
    if (existing) await tx`UPDATE workflow_skills SET archived_at=NULL WHERE id=${existing.id}`;
    const res = (await studioSkills(
      tx,
      who,
      tier,
      "POST",
      existing ? `/v1/studio/skills/${existing.id}/versions` : "/v1/studio/skills",
      existing
        ? { definition: bundle.definition, examples: bundle.examples ?? [] }
        : { bundle: { ...bundle, format: "trinity.skill/1" } },
      id,
    ))!;
    const body = await res.json();
    if (!res.ok) throw new Refused(body.code);
    await tx`UPDATE workflow_skills SET plugin_id=${id} WHERE id=${body.id}`;
    kept.push(body.id);
  }
  const rows =
    await tx`SELECT id FROM workflow_skills WHERE plugin_id=${id} AND archived_at IS NULL`;
  for (const r of rows)
    if (!kept.includes(r.id))
      await tx`UPDATE workflow_skills SET archived_at=now() WHERE id=${r.id}`;
  return parsed.manifest;
}

export async function plugins(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
): Promise<Response | null> {
  if (path !== "/v1/plugins" && !path.startsWith("/v1/plugins/")) return null;
  if (req.method === "GET" && path === "/v1/plugins/catalog")
    return scoped(db, who, async (tx) => {
      const w = await lockWorkspace(tx, who);
      if (!w?.tier) return json("not_authorized", 403);
      const installed = await packageStates(tx);
      const catalog = marketplace();
      return json("ok", 200, {
        publisherCatalogValid: catalog.valid,
        packages: catalog.packages.map(({ manifest, source }) => {
          const current = installed.find((p) => p.key === manifest.key);
          return {
            manifest,
            source,
            provenance: provenance(manifest),
            installed: !!current,
            status: catalogStatus(manifest, current),
            currentVersion: current?.version ?? null,
          };
        }),
      });
    });
  if (req.method === "GET" && path === "/v1/plugins")
    return scoped(db, who, async (tx) => {
      const rows =
        await tx`SELECT p.id,p.key,p.name,p.publisher,p.enabled,p.version,v.manifest,v.digest,
          (SELECT jsonb_agg(x.version ORDER BY x.created_at DESC) FROM plugin_versions x WHERE x.plugin_id=p.id) AS versions
        FROM plugins p JOIN plugin_versions v ON v.plugin_id=p.id AND v.version=p.version ORDER BY p.name`;
      return json("ok", 200, {
        plugins: rows.map(
          ({ manifest, versions, ...p }: { manifest: unknown; versions: unknown }) => ({
            ...p,
            provenance: provenance(fromJson(manifest)),
            permissions: fromJson<{ permissions: string[] }>(manifest).permissions,
            dependencies: fromJson<{ dependencies?: unknown[] }>(manifest).dependencies ?? [],
            versions: fromJson(versions),
          }),
        ),
      });
    });
  if (req.method !== "POST") return json("method_not_allowed", 405);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json("invalid_request", 400);
  if (path === "/v1/plugins/inspect") {
    const parsed = parsePlugin(body["manifest"]);
    if (!parsed.ok) return json(parsed.error, 400);
    if (JSON.stringify(parsed.manifest).length > 64_000) return json("invalid_plugin", 400);
    const { w, installed } = await scoped(db, who, async (tx) => ({
      w: await lockWorkspace(tx, who),
      installed: await packageStates(tx),
    }));
    if (!canExecuteStudio(w)) return json("not_authorized", 403);
    return json("review", 200, packageReview(who, parsed, installed));
  }
  const reviewRoute = new RegExp(`^/v1/plugins/(${UUID})/review-version$`, "i").exec(path);
  if (reviewRoute)
    return scoped(db, who, async (tx) => {
      const w = await lockWorkspace(tx, who);
      if (!canExecuteStudio(w)) return json("not_authorized", 403);
      const [row] =
        await tx`SELECT manifest FROM plugin_versions WHERE plugin_id=${reviewRoute[1]!} AND version=${String(body["version"] ?? "")}`;
      if (!row) return json("not_found", 404);
      const parsed = parsePlugin(fromJson(row.manifest));
      if (!parsed.ok) return json(parsed.error, 400);
      return json("review", 200, {
        manifest: parsed.manifest,
        ...packageReview(who, parsed, await packageStates(tx)),
      });
    });

  const match = route.exec(path);
  if (!match && path !== "/v1/plugins") return json("not_found", 404);
  try {
    return await scoped(db, who, async (tx) => {
      const w = await lockWorkspace(tx, who);
      // Switching a package off must work even when the workspace is paused.
      if (!w || (match?.[2] !== "disable" && !canExecuteStudio(w)))
        return json("not_authorized", 403);
      const tier = (w.tier ?? "essential") as Tier;
      const installed = await packageStates(tx);
      if (!match) {
        const parsed = parsePlugin(body["manifest"]);
        if (!parsed.ok) return json(parsed.error, 400);
        const m = parsed.manifest;
        const trust = provenance(m);
        if (trust.status === "blocked") return json(trust.reason, 409);
        // The owner confirms the permissions they were shown, not whatever the file says now.
        const agreed = body["permissions"];
        if (
          !Array.isArray(agreed) ||
          canonical([...agreed].sort()) !== canonical([...m.permissions].sort()) ||
          body["reviewDigest"] !== reviewDigest(who, m, installed)
        )
          return json("permissions_not_confirmed", 409, { permissions: m.permissions });
        const serialized = JSON.stringify(m);
        if (serialized.length > 64_000) return json("invalid_plugin", 400);
        const digest = sha256(canonical(m));
        const current = installed.find((p) => p.key === m.key);
        if (
          current &&
          current.version !== m.version &&
          dependentClosure(m.key, installed).some((p) => p.key !== m.key)
        )
          throw new Refused("plugin_dependency_in_use");
        if (
          dependencyIssues(
            {
              id: current?.id ?? "",
              key: m.key,
              version: m.version,
              digest,
              enabled: true,
              dependencies: m.dependencies ?? [],
            },
            installed,
          ).length
        )
          throw new Refused("plugin_dependency_unavailable");
        const [plugin] =
          await tx`INSERT INTO plugins(customer_id,workspace_id,key,name,publisher,version)
          VALUES(${who.customer_id},${who.workspace_id},${m.key},${m.name},${m.publisher},${m.version})
          ON CONFLICT(workspace_id,key) DO UPDATE SET name=${m.name},updated_at=now() RETURNING id,publisher`;
        if (plugin.publisher !== m.publisher) throw new Refused("publisher_changed");
        const [seen] = await tx`SELECT digest,manifest FROM plugin_versions
          WHERE plugin_id=${plugin.id} AND version=${m.version}`;
        // A published version never changes; new content needs a new number.
        if (seen && canonical(fromJson(seen.manifest)) !== canonical(m))
          throw new Refused("version_content_changed");
        if (seen && current?.enabled && current.version === m.version && current.digest === digest)
          return json("already_installed", 200, { id: plugin.id, digest });
        if (!seen)
          await tx`INSERT INTO plugin_versions(plugin_id,customer_id,workspace_id,version,manifest,digest)
            VALUES(${plugin.id},${who.customer_id},${who.workspace_id},${m.version},${serialized}::text::jsonb,${digest})`;
        await activate(tx, who, tier, plugin.id, m);
        await tx`UPDATE plugins SET version=${m.version},enabled=true WHERE id=${plugin.id}`;
        return json("installed", 201, { id: plugin.id, digest });
      }
      const [, id, verb] = match;
      const [plugin] = await tx`SELECT id,version,key FROM plugins WHERE id=${id!}`;
      if (!plugin) return json("not_found", 404);
      if (verb === "disable") {
        const affected = [
          ...new Set([id!, ...dependentClosure(plugin.key, installed).map((p) => p.id)]),
        ];
        let cancelledRuns = 0;
        for (const affectedId of affected) {
          await tx`UPDATE workflow_skills SET archived_at=now() WHERE plugin_id=${affectedId} AND archived_at IS NULL`;
          await tx`UPDATE plugins SET enabled=false,updated_at=now() WHERE id=${affectedId}`;
          // Stop outstanding pinned executions and their delegated work in the same
          // workspace-locked transaction. Re-enabling a package never resurrects these runs.
          const stopped = await tx`UPDATE workflow_runs r SET status='cancelled',lease_owner=NULL,
          lease_expires_at=NULL,updated_at=now()
          WHERE r.status IN ('queued','running','waiting','paused')
          AND EXISTS(SELECT 1 FROM workflow_versions v JOIN workflow_skills s
            ON v.definition @> jsonb_build_object('skills',jsonb_build_array(jsonb_build_object('id',s.id::text)))
            WHERE v.workflow_id=r.workflow_id AND v.version=r.version AND s.plugin_id=${affectedId})
          RETURNING r.id`;
          for (const run of stopped) {
            await event(tx, who, run.id, "plugin_skill_revoked");
            await withdraw(tx, who, run.id);
            await cascade(tx, who, run.id, "cancel");
          }
          cancelledRuns += stopped.length;
        }
        return json("disabled", 200, { cancelledRuns, disabledPackages: affected.length });
      }
      const version = verb === "rollback" ? String(body["version"] ?? "") : plugin.version;
      const [row] =
        await tx`SELECT manifest,digest FROM plugin_versions WHERE plugin_id=${id!} AND version=${version}`;
      if (!row) return json("not_found", 404);
      const parsed = parsePlugin(fromJson(row.manifest));
      if (!parsed.ok) throw new Refused(parsed.error);
      const trust = provenance(parsed.manifest);
      if (trust.status === "blocked") throw new Refused(trust.reason);
      const prior = installed.find((p) => p.id === id)?.permissions ?? [];
      if (parsed.manifest.permissions.some((p) => !prior.includes(p))) {
        const agreed = body["permissions"];
        if (
          !Array.isArray(agreed) ||
          canonical([...agreed].sort()) !== canonical([...parsed.manifest.permissions].sort()) ||
          body["reviewDigest"] !== reviewDigest(who, parsed.manifest, installed)
        )
          throw new Refused("permissions_not_confirmed");
      }
      if (
        version !== plugin.version &&
        dependentClosure(plugin.key, installed).some((p) => p.key !== plugin.key)
      )
        throw new Refused("plugin_dependency_in_use");
      if (
        dependencyIssues(
          {
            id: id!,
            key: plugin.key,
            version,
            digest: row.digest,
            enabled: true,
            dependencies: parsed.manifest.dependencies ?? [],
          },
          installed,
        ).length
      )
        throw new Refused("plugin_dependency_unavailable");
      await activate(tx, who, tier, id!, fromJson(row.manifest));
      await tx`UPDATE plugins SET version=${version},enabled=true,updated_at=now() WHERE id=${id!}`;
      return json(verb === "rollback" ? "rolled_back" : "enabled");
    });
  } catch (error) {
    if (error instanceof Refused) return json(error.message, 409);
    throw error;
  }
}
