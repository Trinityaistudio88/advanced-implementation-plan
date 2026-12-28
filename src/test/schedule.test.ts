import { describe, expect, it } from "vitest";
import { parseCron } from "@/domain/workflow/cron";
import { classifyFailure } from "@/domain/workflow/failure";
import { nextRun, validSchedule, type Schedule } from "@/domain/workflow/graph";

const at = (cron: string, after: string, timezone = "UTC") =>
  nextRun({ at: "00:00", days: [0], timezone, cron }, new Date(after)).toISOString();

describe("cron schedules", () => {
  it("supports steps, ranges, lists and month boundaries", () => {
    expect(at("*/15 * * * *", "2026-12-28T10:07:00Z")).toBe("2026-12-28T10:15:00.000Z");
    expect(at("30 9 * * 1-5", "2027-01-01T10:00:00Z")).toBe("2027-01-04T09:30:00.000Z");
    expect(at("0 0 1,15 * *", "2026-12-15T00:00:00Z")).toBe("2027-01-01T00:00:00.000Z");
    expect(at("0 0 29 2 *", "2026-12-28T00:00:00Z")).toBe("2028-02-29T00:00:00.000Z");
  });
  it("matches day of month or weekday when both are restricted", () => {
    expect(at("0 12 13 * 5", "2026-12-28T00:00:00Z")).toBe("2027-01-01T12:00:00.000Z");
  });
  it("keeps local wall time and skips a time that does not exist", () => {
    // New York jumps from 02:00 to 03:00 on 14 March 2027.
    expect(at("30 2 * * *", "2027-03-13T12:00:00Z", "America/New_York")).toBe(
      "2027-03-15T06:30:00.000Z",
    );
    expect(at("0 7 * * *", "2026-12-28T00:00:00Z", "America/Bogota")).toBe(
      "2026-12-28T12:00:00.000Z",
    );
  });
  it("rejects malformed and impossible expressions", () => {
    for (const bad of ["", "* * * *", "60 * * * *", "*/0 * * * *", "5-1 * * * *", "0 0 30 2 *"])
      expect(parseCron(bad), bad).toBeNull();
    expect(validSchedule({ timezone: "UTC", cron: "bad" } as Schedule)).toBe(false);
  });
});

describe("failure classes", () => {
  it("never calls an unknown outcome retryable", () => {
    expect(classifyFailure("reconciliation_required")).toBe("unresolved");
    expect(classifyFailure("budget_exceeded")).toBe("resource");
    expect(classifyFailure("something_new")).toBe("permanent");
  });
});
