import { describe, expect, it } from "vitest";
import { featuresIntroducedBy, NOT_YET_DELIVERED, TIER_ORDER } from "@/domain/entitlements";
import { PLAYS, playRequest } from "@/domain/plays";
import { buyLink } from "@/domain/store";

describe("what buyers are shown", () => {
  it("never lists a feature that is not built", () => {
    const shown = TIER_ORDER.flatMap((t) => featuresIntroducedBy(t).map((e) => e.feature));
    for (const missing of NOT_YET_DELIVERED) expect(shown).not.toContain(missing);
    expect(shown.length).toBeGreaterThan(0);
  });

  it("offers a Buy button only for a secure checkout link", () => {
    expect(buyLink("pro", {})).toBeNull();
    expect(buyLink("pro", { pro: "" })).toBeNull();
    expect(buyLink("pro", { pro: "http://pay.example.com" })).toBeNull();
    expect(buyLink("pro", { pro: "javascript:alert(1)" })).toBeNull();
    expect(buyLink("pro", { pro: "https://pay.example.com/pro" })).toBe(
      "https://pay.example.com/pro",
    );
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
