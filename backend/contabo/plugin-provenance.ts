import { createPublicKey, verify } from "node:crypto";
import { canonical } from "../../src/domain/actions/registry";
import { parsePlugin, type PluginManifest } from "../../src/domain/workflow/plugin";

type Key = { publisher: string; keyId: string; publicKey: string };
type Trust = { requireSigned: boolean; keys: Key[] };
export type Provenance =
  | { status: "verified"; keyId: string }
  | { status: "unsigned" }
  | { status: "blocked"; reason: string };

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, fields: string[]) =>
  Object.keys(v).length === fields.length && fields.every((f) => Object.hasOwn(v, f));

/** Operator-supplied public keys only. Invalid configuration never becomes permissive. */
export function parseTrust(raw: string | undefined): Trust | null {
  if (!raw?.trim()) return { requireSigned: false, keys: [] };
  if (raw.length > 32_000) return null;
  try {
    const p: unknown = JSON.parse(raw);
    if (
      !record(p) ||
      !exact(p, ["requireSigned", "keys"]) ||
      typeof p["requireSigned"] !== "boolean" ||
      !Array.isArray(p["keys"]) ||
      p["keys"].length > 100
    )
      return null;
    const seen = new Set<string>();
    for (const k of p["keys"]) {
      if (
        !record(k) ||
        !exact(k, ["publisher", "keyId", "publicKey"]) ||
        typeof k["publisher"] !== "string" ||
        !k["publisher"].trim() ||
        k["publisher"].length > 80 ||
        typeof k["keyId"] !== "string" ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(k["keyId"]) ||
        typeof k["publicKey"] !== "string" ||
        !/^[a-f0-9]{64}$/.test(k["publicKey"])
      )
        return null;
      const id = canonical([k["publisher"], k["keyId"]]);
      if (seen.has(id)) return null;
      seen.add(id);
    }
    return { requireSigned: p["requireSigned"], keys: p["keys"] as Key[] };
  } catch {
    return null;
  }
}

/** Domain-separated Ed25519 message; the key identifier is signed as well as the manifest. */
export function signingMessage(manifest: PluginManifest, keyId: string) {
  const { signature: _signature, ...unsigned } = manifest;
  return "trinity.plugin.signature/1\n" + canonical([keyId, unsigned]);
}

export function provenance(
  manifest: PluginManifest,
  raw = process.env["TRINITY_PLUGIN_TRUST_JSON"],
): Provenance {
  const policy = parseTrust(raw);
  if (!policy) return { status: "blocked", reason: "plugin_trust_config_invalid" };
  const keys = policy.keys.filter((k) => k["publisher"] === manifest.publisher);
  const signature = manifest.signature;
  if (!signature)
    return policy.requireSigned || keys.length
      ? { status: "blocked", reason: "plugin_signature_required" }
      : { status: "unsigned" };
  const key = keys.find((k) => k["keyId"] === signature.keyId);
  if (!key) return { status: "blocked", reason: "plugin_signer_unknown" };
  try {
    // DER SubjectPublicKeyInfo prefix for a raw 32-byte Ed25519 public key.
    const publicKey = createPublicKey({
      key: Buffer.from("302a300506032b6570032100" + key.publicKey, "hex"),
      type: "spki",
      format: "der",
    });
    if (
      verify(
        null,
        Buffer.from(signingMessage(manifest, signature.keyId)),
        publicKey,
        Buffer.from(signature.value, "hex"),
      )
    )
      return { status: "verified", keyId: signature.keyId };
  } catch {
    // Unsupported/malformed keys and signatures fail closed.
  }
  return { status: "blocked", reason: "plugin_signature_invalid" };
}

/** Signed packages attest the current template only, never arbitrary edits to a workflow.
 * A pinned skill must still be identical to the active signed package's normalized skill. */
export function signedSkillMatches(
  manifest: PluginManifest,
  name: string,
  definition: unknown,
): boolean {
  const parsed = parsePlugin(manifest);
  if (!parsed.ok) return false;
  return parsed.skills.some((skill) => {
    if (String(skill.name).trim().toLowerCase() !== name.trim().toLowerCase()) return false;
    const source = skill.definition;
    return (
      record(source) &&
      canonical({ ...source, trigger: { type: "manual" } }) === canonical(definition)
    );
  });
}
