import { describe, expect, it } from "vitest";
import { daypart, forYou, LIFE_AREAS } from "@/domain/life";

describe("for you", () => {
  it("follows the time of day", () => {
    expect([daypart(6), daypart(13), daypart(22), daypart(2)]).toEqual([
      "morning",
      "midday",
      "evening",
      "evening",
    ]);
  });
  it("offers the chosen areas, at most three, ignoring unknown and repeated ones", () => {
    const ids = forYou(["money", "money", "nope", "family", "home", "health"], 8).map((r) => r.id);
    expect(ids).toEqual(["open", "money", "family", "home"]);
    expect(forYou([], 20).map((r) => r.id)).toEqual(["close"]);
  });
  it("has both languages for every offer", () => {
    for (const area of LIFE_AREAS)
      for (const r of forYou([area], 9))
        for (const text of [r.title.en, r.title.es, r.prompt.en, r.prompt.es])
          expect(text).toBeTruthy();
  });
});
