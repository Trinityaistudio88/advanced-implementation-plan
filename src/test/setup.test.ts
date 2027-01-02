import { describe, expect, it } from "vitest";
import { setupProgress, setupSteps, type SetupInput } from "@/domain/setup";

const empty: SetupInput = { name: " ", areas: 0, ai: false, apps: false, installed: false };

describe("setup", () => {
  it("counts only what the screen can know", () => {
    expect(setupProgress(empty)).toEqual({ done: 0, total: 5 });
    expect(setupProgress({ ...empty, name: "Ana", areas: 2, ai: null, apps: null })).toEqual({
      done: 2,
      total: 3,
    });
  });
  it("keeps the order a new customer follows", () => {
    expect(setupSteps(empty).map((s) => s.id)).toEqual(["name", "life", "ai", "apps", "phone"]);
  });
});
