import { describe, expect, it } from "vitest";
import { diagnose, onboarding, type Facts } from "./success";

const healthy: Facts = {
  tier: "pro",
  paused: false,
  models: 1,
  memories: 1,
  automations: 1,
  connections: [{ name: "Work", status: "ready" }],
  stoppedWorkers: [],
  stuckRuns: 0,
  suspended: 0,
  uncertainActions: 0,
  pendingApprovals: 0,
  actionsStopped: false,
  requestsToday: 0,
  dailyLimit: 20,
  devicesWithAlerts: 1,
};

describe("diagnostics", () => {
  it("is silent when everything works", () => {
    expect(diagnose(healthy)).toEqual([]);
    expect(onboarding(healthy).every((s) => s.done)).toBe(true);
  });
  it("names each fault and who can fix it", () => {
    const found = diagnose({
      ...healthy,
      tier: null,
      paused: true,
      models: 0,
      requestsToday: 20,
      stoppedWorkers: ["mission"],
      stuckRuns: 3,
      connections: [{ name: "Shop", status: "error" }],
      uncertainActions: 1,
      suspended: 1,
      actionsStopped: true,
      pendingApprovals: 2,
    });
    expect(found.map((p) => p.code)).toEqual([
      "no_license",
      "paused",
      "no_model",
      "daily_limit",
      "worker_stopped",
      "connection_failed",
      "outcome_unknown",
      "automation_suspended",
      "actions_stopped",
      "waiting_for_you",
    ]);
    expect(found.find((p) => p.code === "worker_stopped")).toMatchObject({
      owner: "operator",
      detail: "mission",
    });
    expect(diagnose({ ...healthy, stuckRuns: 1 })[0]!.code).toBe("stuck_runs");
    expect(onboarding({ ...healthy, devicesWithAlerts: 0 }).at(-1)!.done).toBe(false);
  });
});
