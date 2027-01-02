import { welcomeMessage } from "@/domain/access-key";
import { describe, expect, it } from "vitest";
import { hasFeature } from "@/domain/entitlements";
import { ADVISORS, PLAYS, councilRequest, playRequest, playSample, playTier } from "@/domain/plays";
import { SKILL_LIBRARY } from "@/domain/skills/library";
import { pickSkills } from "@/domain/skills/select";

const filled = (p: (typeof PLAYS)[number]) =>
  Object.fromEntries(p.fields.map((f) => [f.id, f.example.en]));

describe("one-tap plays", () => {
  it("each brings in its own skill on its plan and not below", () => {
    for (const p of PLAYS) {
      expect(SKILL_LIBRARY.some((s) => s.name === p.skill)).toBe(true);
      const request = playRequest(p, filled(p), "en")!;
      const tier = playTier(p);
      expect(pickSkills(request, tier, []).map((s) => s.name)).toEqual([p.skill]);
      if (tier === "pro")
        expect(pickSkills(request, "essential", []).map((s) => s.name)).not.toContain(p.skill);
      expect(playSample(request)).toEqual(p.sample);
    }
  });
  it("gives every plan something and waits for every blank", () => {
    expect(new Set(PLAYS.map(playTier))).toEqual(new Set(["essential", "pro"]));
    expect(playRequest(PLAYS[0]!, { list: "  " }, "es")).toBeNull();
    expect(hasFeature("essential", "plays.business")).toBe(false);
  });
  it("seats at most three advisors, only on the top plan", () => {
    const request = councilRequest(
      ADVISORS.map((a) => a.name),
      "Raise my prices?",
    )!;
    expect(pickSkills(request, "omni", [])).toHaveLength(3);
    for (const s of pickSkills(request, "pro", []))
      expect(ADVISORS.map((a) => a.name)).not.toContain(s.name);
    expect(councilRequest([], "x")).toBeNull();
    expect(councilRequest(["red-team"], " ")).toBeNull();
  });
});

describe("hand-sale welcome message", () => {
  it("carries the install link, the plan and the key", () => {
    const text = welcomeMessage("pro", "TRI-AAAAA", "https://app.example.com");
    expect(text).toContain("https://app.example.com/get");
    expect(text).toContain("PRO");
    expect(text).toContain("TRI-AAAAA");
  });
});
