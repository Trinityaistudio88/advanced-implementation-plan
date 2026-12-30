/** A plugin is data: saved skills and the permissions they need. Any code in it runs only as a
 * sandboxed step, and only when the package declares "code.run". */
import { TOOLS } from "../actions/registry";
import { validate, type Definition } from "./graph";
import { describeSkill, parseBundle } from "./skill";

export const PLUGIN_FORMAT = "trinity.plugin/1";
export const CODE_PERMISSION = "code.run";
export interface PluginDependency {
  key: string;
  version: string;
  digest: string;
}
export interface PluginManifest {
  format: typeof PLUGIN_FORMAT;
  key: string;
  name: string;
  version: string;
  publisher: string;
  description: string;
  permissions: string[];
  skills: unknown[];
  dependencies?: PluginDependency[];
  signature?: { keyId: string; value: string };
}
const FIELDS = [
  "format",
  "key",
  "name",
  "version",
  "publisher",
  "description",
  "permissions",
  "skills",
  "dependencies",
  "signature",
];
const short = (v: unknown, max: number): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= max;

export function parsePlugin(raw: unknown) {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("invalid_plugin");
  const p = raw as unknown as PluginManifest;
  if (p.format !== PLUGIN_FORMAT || Object.keys(raw).some((k) => !FIELDS.includes(k)))
    return fail("invalid_plugin");
  if (
    typeof p.key !== "string" ||
    !/^[a-z][a-z0-9-]{1,39}$/.test(p.key) ||
    !short(p.name, 80) ||
    typeof p.version !== "string" ||
    !/^\d+\.\d+\.\d+$/.test(p.version) ||
    !short(p.publisher, 80) ||
    typeof p.description !== "string" ||
    p.description.length > 500 ||
    !Array.isArray(p.permissions) ||
    p.permissions.some(
      (x) => typeof x !== "string" || (x !== CODE_PERMISSION && !Object.hasOwn(TOOLS, x)),
    ) ||
    new Set(p.permissions).size !== p.permissions.length ||
    !Array.isArray(p.skills) ||
    !p.skills.length ||
    p.skills.length > 10
  )
    return fail("invalid_plugin");
  if (p.signature !== undefined) {
    const sig = p.signature;
    if (
      !sig ||
      typeof sig !== "object" ||
      Array.isArray(sig) ||
      Object.keys(sig).length !== 2 ||
      typeof sig.keyId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(sig.keyId) ||
      typeof sig.value !== "string" ||
      !/^[a-f0-9]{128}$/.test(sig.value)
    )
      return fail("invalid_plugin_signature");
  }
  if (p.dependencies !== undefined) {
    if (!Array.isArray(p.dependencies) || p.dependencies.length > 10)
      return fail("invalid_plugin_dependencies");
    const keys = new Set<string>();
    for (const d of p.dependencies) {
      if (
        !d ||
        typeof d !== "object" ||
        Array.isArray(d) ||
        Object.keys(d).some((k) => !["key", "version", "digest"].includes(k)) ||
        typeof d.key !== "string" ||
        !/^[a-z][a-z0-9-]{1,39}$/.test(d.key) ||
        d.key === p.key ||
        keys.has(d.key) ||
        typeof d.version !== "string" ||
        !/^\d+\.\d+\.\d+$/.test(d.version) ||
        typeof d.digest !== "string" ||
        !/^[a-f0-9]{64}$/.test(d.digest)
      )
        return fail("invalid_plugin_dependencies");
      keys.add(d.key);
    }
  }
  const skills = [];
  const names = new Set<string>();
  for (const item of p.skills) {
    const bundle = parseBundle(item);
    if (!bundle || !short(bundle.name, 60) || validate(bundle.definition).length)
      return fail("invalid_plugin_skill");
    const name = String(bundle.name).trim().toLowerCase();
    if (names.has(name)) return fail("duplicate_plugin_skill");
    names.add(name);
    // A package can never use a tool it did not declare and the owner did not see.
    const manifest = describeSkill(bundle.definition as Definition);
    const used = [...manifest.tools, ...(manifest.runsCode ? [CODE_PERMISSION] : [])];
    if (used.some((t: string) => !p.permissions.includes(t))) return fail("undeclared_permission");
    skills.push(bundle);
  }
  return { ok: true as const, manifest: p, skills };
}
