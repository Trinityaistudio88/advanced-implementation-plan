import { describe, expect, it } from "vitest";
import { RELEASE_GATES, releaseReadiness } from "@/domain/release-readiness";

const commit = "a".repeat(40);
const now = new Date("2026-12-31T12:00:00Z");
const fixture = () => ({
  format: "trinity.release-evidence/1",
  commit,
  checks: RELEASE_GATES.map((gate) => ({
    gate: String(gate),
    commit,
    observedAt: now.toISOString(),
    result: "pass",
    evidenceSha256: "b".repeat(64),
    testerId: "authorized-tester",
  })),
});

describe("release evidence gate", () => {
  it("allows review but never asserts commercial certification", () => {
    expect(releaseReadiness(fixture(), commit, now)).toEqual({
      readyForReleaseReview: true,
      missing: [],
      invalid: [],
      certified: false,
    });
  });
  it("rejects missing and failed checks, stale evidence and a different build", () => {
    const input = fixture();
    input.checks.pop();
    input.checks[0]!.result = "fail";
    input.checks[1]!.observedAt = "2026-01-01T00:00:00Z";
    input.checks[2]!.commit = "c".repeat(40);
    const result = releaseReadiness(input, commit, now);
    expect(result.readyForReleaseReview).toBe(false);
    expect(result.missing).toHaveLength(4);
    expect(result.invalid).toHaveLength(3);
  });
  it("rejects duplicate, unknown, future and malformed evidence", () => {
    const input = fixture();
    input.checks[1]!.gate = input.checks[0]!.gate;
    input.checks[2]!.gate = "unknown";
    input.checks[3]!.observedAt = "2027-01-01T00:00:00Z";
    input.checks[4]!.evidenceSha256 = "not-a-digest";
    expect(releaseReadiness(input, commit, now).readyForReleaseReview).toBe(false);
    expect(releaseReadiness(input, "wrong", now).readyForReleaseReview).toBe(false);
    expect(releaseReadiness(null, commit, now).readyForReleaseReview).toBe(false);
  });
});
