import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { PLUGIN_FORMAT, parsePlugin, type PluginManifest } from "@/domain/workflow/plugin";
import {
  parseTrust,
  provenance,
  signedSkillMatches,
  signingMessage,
} from "../../backend/contabo/plugin-provenance";
const definition = {
  schema: 1,
  trigger: { type: "manual" },
  nodes: [{ id: "say", type: "notify", label: "Say", config: { message: "hello" } }],
  edges: [],
};
const manifest: PluginManifest = {
  format: PLUGIN_FORMAT,
  key: "package",
  name: "Package",
  version: "1.0.0",
  publisher: "Publisher",
  description: "",
  permissions: [],
  skills: [{ format: "trinity.skill/1", name: "Hello", definition }],
};
const pair = generateKeyPairSync("ed25519");
const publicKey = pair.publicKey
  .export({ type: "spki", format: "der" })
  .subarray(-32)
  .toString("hex");
const policy = JSON.stringify({
  requireSigned: false,
  keys: [{ publisher: "Publisher", keyId: "release", publicKey }],
});
const signed: PluginManifest = {
  ...manifest,
  signature: {
    keyId: "release",
    value: sign(null, Buffer.from(signingMessage(manifest, "release")), pair.privateKey).toString(
      "hex",
    ),
  },
};
describe("publisher provenance", () => {
  it("accepts a valid signature only from a configured publisher and key", () => {
    expect(parsePlugin(signed).ok).toBe(true);
    expect(provenance(signed, policy)).toEqual({ status: "verified", keyId: "release" });
    expect(provenance({ ...signed, publisher: "Someone else" }, policy)).toMatchObject({
      status: "blocked",
      reason: "plugin_signer_unknown",
    });
    expect(provenance(signed, "")).toMatchObject({
      status: "blocked",
      reason: "plugin_signer_unknown",
    });
  });
  it("detects tampering and refuses malformed signatures", () => {
    expect(provenance({ ...signed, description: "changed" }, policy)).toMatchObject({
      status: "blocked",
      reason: "plugin_signature_invalid",
    });
    expect(parsePlugin({ ...signed, signature: { keyId: "release", value: "0" } }).ok).toBe(false);
    expect(parsePlugin({ ...signed, signature: { ...signed.signature, publicKey } }).ok).toBe(
      false,
    );
  });
  it("allows unsigned legacy packages only under permissive policy and blocks malformed settings", () => {
    expect(provenance(manifest, "")).toEqual({ status: "unsigned" });
    expect(provenance(manifest, policy)).toMatchObject({
      status: "blocked",
      reason: "plugin_signature_required",
    });
    expect(provenance(manifest, '{"requireSigned":true,"keys":[]}')).toMatchObject({
      status: "blocked",
    });
    expect(provenance(manifest, "{}")).toMatchObject({
      status: "blocked",
      reason: "plugin_trust_config_invalid",
    });
    expect(parseTrust('{"requireSigned":false,"keys":[{}]}')).toBeNull();
  });
  it("only attests the exact active package skill template", () => {
    expect(signedSkillMatches(signed, "hello", definition)).toBe(true);
    expect(signedSkillMatches(signed, "hello", { ...definition, nodes: [] })).toBe(false);
    expect(signedSkillMatches(signed, "different", definition)).toBe(false);
  });
});
