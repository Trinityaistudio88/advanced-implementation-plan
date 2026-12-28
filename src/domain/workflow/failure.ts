/** Turns a stored step error into a class and the only safe next move. Advice never bypasses a
 * permission, and an unknown effect is never "retry". */
export type FailureClass =
  | "transient"
  | "permission"
  | "resource"
  | "configuration"
  | "provider"
  | "dependency"
  | "defect"
  | "security"
  | "unresolved"
  | "permanent";

const CLASSES: Record<FailureClass, string[]> = {
  unresolved: ["reconciliation_required", "child_outcome_unresolved", "outcome_uncertain"],
  transient: ["unavailable", "lease_expired"],
  provider: [
    "provider_rejected",
    "provider_unverified",
    "provider_refused",
    "gateway_rejected",
    "gateway_unverified",
    "usage_unverified",
  ],
  dependency: ["page_unavailable", "provider_unreachable"],
  defect: ["invalid_state", "workflow_invalid", "reservation_transition_denied"],
  security: ["approval_mismatch", "invalid_signature", "tool_changed_or_disabled"],
  permission: [
    "unauthorized",
    "not_authorized",
    "upgrade_required",
    "model_not_authorized",
    "rejected",
  ],
  resource: ["budget_exceeded", "daily_action_limit", "daily_run_limit", "expired"],
  configuration: [
    "inference_not_configured",
    "vault_not_configured",
    "vault_unavailable",
    "subworkflow_unavailable",
    "subworkflow_depth",
    "delegated_budget_not_supported",
    "objective_needs_no_specialists",
  ],
  permanent: [],
};

export const FAILURE_ADVICE: Record<FailureClass, string> = {
  transient: "A temporary problem. Retrying the failed steps is safe.",
  permission: "Permission is missing or was refused. Review access before running again.",
  resource: "A limit was reached. Raise the limit or wait for it to reset.",
  configuration: "Something is not set up correctly. Fix the step or the connection.",
  provider:
    "The AI or app provider refused or gave no usable answer. Check its status and your plan there.",
  dependency:
    "Another service did not respond. Check that it is up, then run the failed steps again.",
  defect: "Trinity reached a state it should not. Send support the run's trace.",
  security: "A safety check stopped this. Review what changed before approving anything again.",
  unresolved: "The outcome is unknown. Check what really happened before doing it again.",
  permanent: "This step failed. Open the run evidence and change the step.",
};

export function classifyFailure(code: string): FailureClass {
  const found = (Object.keys(CLASSES) as FailureClass[]).find((k) => CLASSES[k].includes(code));
  return found ?? "permanent";
}
