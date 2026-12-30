import { describe, expect, it } from "vitest";
import { liftsLimit, parseBudgetInput } from "@/domain/budget-input";
describe("budget field safety", () => {
  it("distinguishes explicit unlimited from invalid input and converts money exactly to cents", () => {
    expect(parseBudgetInput("")).toBeNull();
    expect(parseBudgetInput("0")).toBe(0);
    expect(parseBudgetInput("13.57", true)).toBe(1357);
    for (const value of ["NaN", "Infinity", "12.345", "-1", "1e6", "10000000001"])
      expect(parseBudgetInput(value, true)).toBeUndefined();
    expect(parseBudgetInput("2.5")).toBeUndefined();
  });
  it("requires deliberate confirmation for raising or removing an existing limit", () => {
    expect(liftsLimit(100, null)).toBe(true);
    expect(liftsLimit(100, 101)).toBe(true);
    expect(liftsLimit(100, 100)).toBe(false);
    expect(liftsLimit(100, 99)).toBe(false);
    expect(liftsLimit(null, 100)).toBe(false);
  });
});
