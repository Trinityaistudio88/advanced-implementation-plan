import { describe, expect, it } from "vitest";
import { featuresIntroducedBy, NOT_YET_DELIVERED, TIER_ORDER } from "@/domain/entitlements";
import { PLAYS, playRequest } from "@/domain/plays";

describe("what buyers are shown", () => {
  it("never lists a feature that is not built", () => {
    const shown = TIER_ORDER.flatMap((t) => featuresIntroducedBy(t).map((e) => e.feature));
    for (const missing of NOT_YET_DELIVERED) expect(shown).not.toContain(missing);
    expect(shown.length).toBeGreaterThan(0);
  });

  it("sends the first plan as one clean request short enough for the address", () => {
    const plan = PLAYS.find((p) => p.id === "plan-day")!;
    for (const lang of ["en", "es"] as const) {
      const ask = playRequest(plan, { list: "x".repeat(160) }, lang)!;
      expect(ask).not.toContain(plan.fields[0]!.label[lang]);
      expect(ask.length).toBeLessThanOrEqual(300);
    }
    expect(playRequest(plan, { list: "  " }, "en")).toBeNull();
  });
});
