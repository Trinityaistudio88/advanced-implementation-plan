/** Evidence completeness gate, not a statement that an attestation is authentic. */
export const RELEASE_GATES = [
  "contabo_https_and_worker_health",
  "encrypted_backup_restore",
  "tenant_isolation_and_session_revocation",
  "authorized_provider_and_budget_receipt",
  "cross_device_chat_and_memory",
  "android_biometrics_and_revocation",
  "ios_biometrics_and_revocation",
  "android_background_fcm",
  "ios_background_apns",
  "android_signed_install_and_update",
  "ios_authorized_install_and_update",
  "windows_signed_install_and_update",
  "macos_signed_install_and_update",
  "desktop_permissions_and_emergency_stop",
  "test_purchase_license_and_refund",
  "recurring_billing_renewal_cancellation_and_entitlement_expiry",
  "customer_activation_and_delivery",
] as const;

const sha = (v: unknown) => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
const digest = (v: unknown) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const day = 86400000;

export function releaseReadiness(raw: unknown, expectedCommit: string, at = new Date()) {
  const missing = new Set<string>(RELEASE_GATES);
  const invalid: string[] = [];
  const seen = new Set<string>();
  const expectedValid = sha(expectedCommit) && Number.isFinite(+at);
  if (
    !expectedValid ||
    !record(raw) ||
    raw["format"] !== "trinity.release-evidence/1" ||
    raw["commit"] !== expectedCommit ||
    !Array.isArray(raw["checks"]) ||
    raw["checks"].length > RELEASE_GATES.length
  ) {
    return {
      readyForReleaseReview: false,
      missing: [...missing],
      invalid: ["manifest"],
      certified: false,
    };
  }
  for (const item of raw["checks"]) {
    if (!record(item) || typeof item["gate"] !== "string" || !missing.has(item["gate"])) {
      invalid.push("unknown_or_duplicate_gate");
      continue;
    }
    const gate = item["gate"];
    if (seen.has(gate)) {
      invalid.push("unknown_or_duplicate_gate");
      continue;
    }
    seen.add(gate);
    const when = typeof item["observedAt"] === "string" ? Date.parse(item["observedAt"]) : NaN;
    if (
      item["commit"] !== expectedCommit ||
      item["result"] !== "pass" ||
      !Number.isFinite(when) ||
      when > +at ||
      when < +at - 30 * day ||
      !digest(item["evidenceSha256"]) ||
      typeof item["testerId"] !== "string" ||
      !/^[A-Za-z0-9_-]{3,64}$/.test(item["testerId"])
    ) {
      invalid.push(gate);
      continue;
    }
    missing.delete(gate);
  }
  return {
    readyForReleaseReview: invalid.length === 0 && missing.size === 0,
    missing: [...missing],
    invalid,
    certified: false,
  };
}
