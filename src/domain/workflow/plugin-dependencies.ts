import type { PluginDependency } from "./plugin";

export interface PackageState {
  id: string;
  key: string;
  version: string;
  digest: string;
  enabled: boolean;
  trusted?: boolean;
  publisher?: string;
  permissions?: string[];
  dependencies: PluginDependency[];
}
export function dependencyIssues(candidate: PackageState, installed: PackageState[]): string[] {
  const graph = new Map(installed.map((p) => [p.key, p]));
  graph.set(candidate.key, candidate);
  const visiting = new Set<string>();
  const checked = new Set<string>();
  const issues = new Set<string>();
  function visit(p: PackageState, depth: number) {
    if (visiting.has(p.key)) {
      issues.add("cycle:" + p.key);
      return;
    }
    if (depth > 32) {
      issues.add("dependency_depth:" + p.key);
      return;
    }
    if (checked.has(p.key)) return;
    visiting.add(p.key);
    for (const d of p.dependencies) {
      const found = graph.get(d.key);
      if (!found || !found.enabled || found.trusted === false) issues.add("unavailable:" + d.key);
      else if (found.version !== d.version || found.digest !== d.digest)
        issues.add("pin_mismatch:" + d.key);
      else visit(found, depth + 1);
    }
    visiting.delete(p.key);
    checked.add(p.key);
  }
  visit(candidate, 0);
  return [...issues].sort();
}

/** All active packages that transitively depend on the given key. */
export function dependentClosure(key: string, installed: PackageState[]) {
  const affected = new Set([key]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of installed) {
      if (!affected.has(p.key) && p.dependencies.some((d) => affected.has(d.key))) {
        affected.add(p.key);
        changed = true;
      }
    }
  }
  return installed.filter((p) => p.enabled && affected.has(p.key));
}
