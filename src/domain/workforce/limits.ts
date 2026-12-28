import { hasFeature } from "../entitlements";
import type { Tier } from "../types";

/** Configurable allowances in one place. Every value is enforced by the backend. */
export interface WorkforceLimits {
  specialists: number;
  concurrency: number;
  customAgents: number;
  teams: number;
  activeMissions: number;
}

export function workforceLimits(tier: Tier): WorkforceLimits {
  if (!hasFeature(tier, "workforce.collaboration"))
    return { specialists: 1, concurrency: 1, customAgents: 1, teams: 0, activeMissions: 1 };
  if (!hasFeature(tier, "orchestration.advanced"))
    return { specialists: 4, concurrency: 3, customAgents: 10, teams: 5, activeMissions: 3 };
  return { specialists: 8, concurrency: 5, customAgents: 50, teams: 25, activeMissions: 10 };
}
