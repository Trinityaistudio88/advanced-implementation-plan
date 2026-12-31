import { createHash } from "node:crypto";
import { canonical } from "../../src/domain/actions/registry";
import { curatedCatalog } from "../../src/domain/workflow/catalog";
import { parsePlugin, type PluginManifest } from "../../src/domain/workflow/plugin";
import { provenance } from "./plugin-provenance";
import type { PackageState } from "../../src/domain/workflow/plugin-dependencies";

/** Compare numeric version parts without floating point or integer overflow. */
export function compareVersion(a: string, b: string) {
  const parts = (v: string) => v.split(".").map((s) => s.replace(/^0+(?=\d)/, ""));
  const aa = parts(a),
    bb = parts(b);
  for (let i = 0; i < 3; i++) {
    const x = aa[i] ?? "",
      y = bb[i] ?? "";
    if (x.length !== y.length) return x.length - y.length;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
/** Operator publishes an offline, bounded signed catalog; no server URL, remote fetch or executable
 * package manager. Reject the entire extension list if any item is malformed or untrusted. */
export function marketplace(
  raw = process.env["TRINITY_PLUGIN_CATALOG_JSON"],
  trust = process.env["TRINITY_PLUGIN_TRUST_JSON"],
) {
  const builtins = curatedCatalog();
  const fallback = {
    valid: false,
    packages: builtins.map((manifest) => ({ manifest, source: "starter" as const })),
  };
  if (!raw?.trim()) return { ...fallback, valid: true };
  if (raw.length > 120000) return fallback;
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list) || list.length > 30) return fallback;
    const keys = new Map(builtins.map((m) => [m.key, m.publisher]));
    const versions = new Set(builtins.map((m) => m.key + ":" + m.version));
    const approved: PluginManifest[] = [];
    for (const item of list) {
      const p = parsePlugin(item);
      if (
        !p.ok ||
        JSON.stringify(p.manifest).length > 64000 ||
        provenance(p.manifest, trust).status !== "verified"
      )
        return fallback;
      const m = p.manifest,
        existing = keys.get(m.key);
      if ((existing && existing !== m.publisher) || versions.has(m.key + ":" + m.version))
        return fallback;
      // Equivalent numeric versions (1.01.0 vs 1.1.0) cannot shadow one another.
      if (
        [...builtins, ...approved].some(
          (x) => x.key === m.key && compareVersion(x.version, m.version) === 0,
        )
      )
        return fallback;
      keys.set(m.key, m.publisher);
      versions.add(m.key + ":" + m.version);
      approved.push(m);
    }
    const packages = [
      ...fallback.packages,
      ...approved.map((manifest) => ({ manifest, source: "publisher" as const })),
    ];
    const latest = new Map<string, (typeof packages)[number]>();
    for (const row of packages) {
      const prev = latest.get(row.manifest.key);
      if (!prev || compareVersion(row.manifest.version, prev.manifest.version) > 0)
        latest.set(row.manifest.key, row);
    }
    return { valid: true, packages: [...latest.values()] };
  } catch {
    return fallback;
  }
}
export function catalogStatus(manifest: PluginManifest, current: PackageState | undefined) {
  if (!current) return "available";
  if (current.publisher !== manifest.publisher) return "publisher_conflict";
  const order = compareVersion(manifest.version, current.version);
  if (
    order === 0 &&
    current.digest !== createHash("sha256").update(canonical(manifest)).digest("hex")
  )
    return "version_conflict";
  return order > 0
    ? "update_available"
    : order < 0
      ? "newer_installed"
      : current.enabled
        ? "installed"
        : "disabled";
}
