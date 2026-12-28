import { describe, expect, it } from "vitest";
import { SKILLS, SPECIALISTS, specialist } from "@/domain/workforce/agents";
import { buildPlan, validPlan, withDependents } from "@/domain/workforce/planning";
import { classify, selectReviewer, selectSpecialists } from "@/domain/workforce/selection";
import { canTransition, isTerminal } from "@/domain/workforce/states";
import { arithmeticErrors, inspectOutput, parseReview } from "@/domain/workforce/verification";

describe("specialist registry", () => {
  it("has unique ids and skills that point at real specialists", () => {
    expect(new Set(SPECIALISTS.map((a) => a.id)).size).toBe(SPECIALISTS.length);
    expect(SKILLS.filter((k) => !specialist(k.capability))).toEqual([]);
  });
  it.each(SPECIALISTS)("$id is chosen for its own scenario", (a) => {
    if (a.category === "governance") {
      expect(selectReviewer(a.scenario).id).toBe(a.id);
      return;
    }
    const picked = selectSpecialists({
      tier: "omni",
      capabilities: classify(a.scenario).capabilities,
    });
    expect(picked.map((p) => p.id)).toContain(a.id);
  });
});

describe("classification and selection", () => {
  it("keeps simple talk direct and marks external actions", () => {
    expect(classify("Hello there").mode).toBe("direct");
    const external = classify("Write and send an email to my client");
    expect(external.intent).toBe("external_action");
    expect(external.requiresApproval).toBe(true);
    expect(external.requiredTools).toEqual([]);
  });
  it("respects the edition's specialist limit", () => {
    const capabilities = classify("Research market, competitors, brand and budget").capabilities;
    expect(selectSpecialists({ tier: "essential", capabilities })).toHaveLength(1);
  });
});

describe("plans and states", () => {
  const plan = buildPlan(
    [specialist("copywriter")!, specialist("research-analyst")!],
    specialist("quality-reviewer")!,
  );
  it("orders research first and review last", () => {
    expect(plan[0]!.agentId).toBe("research-analyst");
    expect(plan.at(-1)!.dependsOn).toEqual(["t1", "t2"]);
    expect(withDependents(plan, ["t1"]).sort()).toEqual(["review", "t1", "t2"]);
  });
  it("rejects cycles and unknown dependencies", () => {
    expect(validPlan(plan)).toBe(true);
    expect(
      validPlan([
        { key: "a", dependsOn: ["b"] },
        { key: "b", dependsOn: ["a"] },
      ]),
    ).toBe(false);
    expect(validPlan([{ key: "a", dependsOn: ["x"] }])).toBe(false);
  });
  it("never leaves a terminal state", () => {
    expect(isTerminal("cancelled")).toBe(true);
    expect(canTransition("cancelled", "queued")).toBe(false);
    expect(canTransition("awaiting_approval", "running")).toBe(false);
  });
});

describe("verification", () => {
  it("recalculates arithmetic", () => {
    expect(arithmeticErrors("$1,200 * 3 = $3,600 and 10% of 500 = 50")).toEqual([]);
    expect(arithmeticErrors("2 + 2 = 5")).toHaveLength(1);
    expect(arithmeticErrors("1 + 2 + 3 = 6")).toEqual([]);
  });
  it("flags invented links and claimed actions", () => {
    const out = inspectOutput("t1", "I have sent it. See https://made-up.example/a for proof.", "");
    expect(out.map((f) => f.check).sort()).toEqual(["false_action", "unverified_source"]);
  });
  it("does not trust a malformed reviewer reply", () => {
    expect(parseReview("fine", ["t1"]).verdict).toBe("unable_to_verify");
    expect(parseReview('{"verdict":"great","findings":[]}', ["t1"]).verdict).toBe(
      "unable_to_verify",
    );
  });
});
