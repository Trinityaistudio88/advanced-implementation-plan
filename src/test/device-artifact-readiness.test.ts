import { describe, expect, it } from "vitest";
import { parseArtifactExpectation } from "@/domain/artifacts";
import { DEVICE_CHECKS, deviceReadiness, type DeviceCapabilities } from "@/domain/device-readiness";

describe("artifact concurrency contract", () => {
  const id = "12345678-1234-1234-1234-123456789abc";
  it("accepts a new unused name or an exact existing document version", () => {
    expect(parseArtifactExpectation({ id: null, version: 0 })).toEqual({ id: null, version: 0 });
    expect(parseArtifactExpectation({ id, version: 2 })).toEqual({ id, version: 2 });
  });
  it("rejects omissions, malformed and out-of-range expectations", () => {
    for (const raw of [
      null,
      {},
      { id: null, version: 1 },
      { id, version: 0 },
      { id, version: 101 },
      { id, version: 1.5 },
      { id: "foreign", version: 1 },
      { id, version: 1, force: true },
    ])
      expect(parseArtifactExpectation(raw)).toBeNull();
  });
});
describe("local device report", () => {
  it("does not infer physical certification or native authority from API support", () => {
    const flags = Object.fromEntries(DEVICE_CHECKS.map((k) => [k, true])) as DeviceCapabilities;
    const report = deviceReadiness(
      { ...flags, secret: "not included" } as DeviceCapabilities,
      new Date("2027-01-01T00:00:00Z"),
    );
    expect(report.checks).toHaveLength(DEVICE_CHECKS.length);
    expect(report.checks.every((c) => c.detected)).toBe(true);
    expect(report.physicalDeviceCertified).toBe(false);
    expect(report.nativeControlAuthorized).toBe(false);
    expect(JSON.stringify(report)).not.toContain("not included");
  });
});
