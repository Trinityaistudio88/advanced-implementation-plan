import type { SQL } from "bun";
import { provenance } from "./plugin-provenance";
import { parsePlugin } from "../../src/domain/workflow/plugin";
import type { PackageState } from "../../src/domain/workflow/plugin-dependencies";

/** Caller holds the workspace lock; row-level security scopes the graph. */
export async function packageStates(tx: SQL): Promise<PackageState[]> {
  const rows = await tx`SELECT p.id,p.key,p.version,p.enabled,v.digest,v.manifest
    FROM plugins p JOIN plugin_versions v ON p.id=v.plugin_id AND p.version=v.version`;
  return rows.map(
    (r: {
      id: string;
      key: string;
      version: string;
      digest: string;
      enabled: boolean;
      manifest: unknown;
    }) => {
      const parsed = parsePlugin(
        typeof r.manifest === "string" ? JSON.parse(r.manifest) : r.manifest,
      );
      if (!parsed.ok) throw new Error("invalid_installed_plugin");
      return {
        id: r.id,
        key: r.key,
        version: r.version,
        digest: r.digest,
        enabled: r.enabled,
        publisher: parsed.manifest.publisher,
        permissions: parsed.manifest.permissions,
        trusted: provenance(parsed.manifest).status !== "blocked",
        dependencies: parsed.manifest.dependencies ?? [],
      };
    },
  );
}
