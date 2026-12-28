import { describe, expect, it } from "vitest";
import { dueAt, simulate, validate, type Definition } from "../domain/workflow/graph";
import { unsafeRepair } from "../domain/workflow/repair";

const flow: Definition = {
  schema: 1,
  trigger: { type: "manual" },
  nodes: [
    { id: "who", type: "ask", label: "Ask", config: { message: "Which client?" } },
    {
      id: "check",
      type: "verify",
      label: "Check",
      config: { left: "steps.who.output", op: "contains", right: "acme" },
    },
    { id: "line", type: "format", label: "Line", config: { template: "For {{steps.who.output}}" } },
    { id: "keep", type: "remember", label: "Keep", config: { content: "{{steps.line.output}}" } },
  ],
  edges: [
    { from: "who", to: "check" },
    { from: "check", to: "line" },
    { from: "line", to: "keep" },
  ],
};

describe("owner, check and text steps", () => {
  it("validates and dry-runs them, failing when the check does not hold", () => {
    expect(validate(flow)).toEqual([]);
    expect(simulate(flow, {}, { who: "Acme" }).outcome).toBe("completed");
    expect(simulate(flow, {}, { who: "Other" }).outcome).toBe("failed");
  });

  it("does not let a suggested repair drop a check or add a memory write", () => {
    const without = structuredClone(flow);
    without.nodes.splice(1, 1);
    without.edges = [
      { from: "who", to: "line" },
      { from: "line", to: "keep" },
    ];
    expect(unsafeRepair(flow, without)).toContain("approval_path_changed");
  });
});

describe("one-off dates", () => {
  const once = { at: "09:00", days: [], timezone: "America/Bogota", date: "2027-03-05" };
  it("fires once and then never again", () => {
    expect(dueAt(once, new Date("2027-01-01T00:00:00Z"))?.toISOString()).toBe(
      "2027-03-05T14:00:00.000Z",
    );
    expect(dueAt(once, new Date("2027-03-05T14:00:00Z"))).toBeNull();
    expect(dueAt(once, new Date("2028-01-01T00:00:00Z"))).toBeNull();
  });
  it("refuses a date that does not exist", () => {
    const trigger = { type: "schedule" as const, schedule: { ...once, date: "2027-02-30" } };
    expect(validate({ ...flow, trigger })).toContain("invalid_schedule");
  });
});
