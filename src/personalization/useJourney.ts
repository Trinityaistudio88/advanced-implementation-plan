import type { JourneyInput } from "@/domain/journey";
import { useApp } from "@/store/store";

/** Collects what the journey rules need from the stored state. */
export function useJourneyInput(): JourneyInput {
  return {
    customerName: useApp((s) => s.customer.name),
    assistant: useApp((s) => s.assistant),
    preferences: useApp((s) => s.preferences),
    tier: useApp((s) => s.license.tier),
    providers: useApp((s) => s.providers),
    integrations: useApp((s) => s.integrations),
    automations: useApp((s) => s.automations),
    items: useApp((s) => s.items),
    memories: useApp((s) => s.memories),
    businesses: useApp((s) => s.businesses),
    learningPaused: useApp((s) => s.learning.paused),
    decidedApprovals: useApp((s) => s.approvals.filter((a) => a.status !== "pending").length),
    completedActions: useApp(
      (s) => s.actions.filter((a) => a.status === "completed_verified").length,
    ),
  };
}
