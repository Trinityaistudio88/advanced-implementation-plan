/**
 * Privacy-conscious product events. Only the listed property names may be
 * attached, so conversation text, memories and credentials can never end up here.
 */
export const EVENT_TYPES = [
  "onboarding_started",
  "onboarding_completed",
  "assistant_personalized",
  "first_interaction_completed",
  "provider_connection_initiated",
  "provider_connection_confirmed",
  "first_task_completed",
  "routine_created",
  "memory_preference_confirmed",
  "upgrade_viewed",
  "upgrade_selected",
  "enhancement_selected",
  "checkout_initiated",
  "payment_verified",
  "license_activated",
  "account_recovery_initiated",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

const ALLOWED_PROPS = [
  "tier",
  "target",
  "sku",
  "pack",
  "provider",
  "command",
  "step",
  "language",
] as const;
type AllowedProp = (typeof ALLOWED_PROPS)[number];
export type EventProps = Partial<Record<AllowedProp, string>>;

export interface ProductEvent {
  id: string;
  type: EventType;
  props: EventProps;
  at: string;
  /** "simulation" events come from the demonstration and must never be reported as production activity. */
  environment: "simulation" | "production";
}

/** Drops every property that is not on the allow-list and trims the rest. */
export function sanitizeProps(props: Record<string, unknown> | undefined): EventProps {
  const out: EventProps = {};
  if (!props) return out;
  for (const key of ALLOWED_PROPS) {
    const value = props[key];
    if (typeof value === "string" && value) out[key] = value.slice(0, 40);
  }
  return out;
}

/** "payment_verified" may only ever be recorded by a production backend. */
export function allowedInSimulation(type: EventType): boolean {
  return type !== "payment_verified";
}

export const LIFECYCLE_STATES = [
  "visitor",
  "registered",
  "license_pending",
  "licensed",
  "onboarding",
  "activated",
  "active",
  "disconnected_integration",
  "inactive",
  "upgrade_eligible",
  "support_requested",
  "refunded",
  "account_deletion_requested",
] as const;
export type LifecycleState = (typeof LIFECYCLE_STATES)[number];

export interface LifecycleInput {
  signedIn: boolean;
  onboarded: boolean;
  licenseStatus: "demo" | "pending" | "active" | "expired" | "refunded" | "under_review";
  completedActions: number;
  expiredIntegrations: number;
}

/** The single lifecycle state for a customer, most urgent condition first. */
export function lifecycleState(input: LifecycleInput): LifecycleState {
  if (!input.signedIn) return "visitor";
  if (input.licenseStatus === "refunded") return "refunded";
  if (input.licenseStatus === "pending") return "license_pending";
  if (!input.onboarded) return "onboarding";
  if (input.expiredIntegrations > 0) return "disconnected_integration";
  if (input.completedActions >= 3) return "active";
  if (input.completedActions >= 1) return "activated";
  return "licensed";
}
