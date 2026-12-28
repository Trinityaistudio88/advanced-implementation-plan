import { describe, expect, it } from "vitest";
import { digestDay, parseInbox, quietSince } from "@/domain/quiet-hours";

const prefs = {
  timezone: "America/Bogota",
  quietStart: "22:00",
  quietEnd: "07:00",
  digestAt: "08:00",
  emailAfterHours: 0,
};

describe("quiet hours and digest", () => {
  it("covers a period across midnight in the chosen timezone", () => {
    // 04:30 UTC is 23:30 in Bogota.
    expect(quietSince(prefs, new Date("2026-03-02T04:30:00Z"))?.toISOString()).toBe(
      "2026-03-02T03:00:00.000Z",
    );
    expect(quietSince(prefs, new Date("2026-03-02T12:00:00Z"))).toBeNull();
  });
  it("owes a digest only after its local time", () => {
    expect(digestDay(prefs, new Date("2026-03-02T12:59:00Z"))).toBeNull();
    expect(digestDay(prefs, new Date("2026-03-02T13:00:00Z"))).toBe("2026-03-02");
  });
  it("rejects half-set, malformed and unknown values", () => {
    expect(parseInbox(prefs)).toEqual(prefs);
    expect(parseInbox({ ...prefs, emailAfterHours: 7 })).toBeNull();
    expect(parseInbox({ ...prefs, quietEnd: null })).toBeNull();
    expect(parseInbox({ ...prefs, digestAt: "8am" })).toBeNull();
    expect(parseInbox({ ...prefs, timezone: "Mars/Base" })).toBeNull();
  });
});
