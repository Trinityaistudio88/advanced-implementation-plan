import { describe, it, expect } from "vitest";
import { validPassageRef, PASSAGE_STRIDE } from "@/domain/document-passage";
describe("version-bound workspace document references", () => {
  const ref = {
    artifactId: "12345678-1234-1234-1234-123456789012",
    version: 1,
    start: 1 + PASSAGE_STRIDE,
    consent: true,
  };
  it("requires explicit consent and a bounded canonical excerpt offset", () => {
    expect(validPassageRef(ref)).toBe(true);
    expect(validPassageRef({ ...ref, consent: false })).toBe(false);
    expect(validPassageRef({ ...ref, start: 2 })).toBe(false);
    expect(validPassageRef({ ...ref, start: 100001 })).toBe(false);
    expect(validPassageRef({ ...ref, version: 0 })).toBe(false);
    expect(validPassageRef({ ...ref, version: 101 })).toBe(false);
    expect(validPassageRef({ ...ref, artifactId: "another tenant" })).toBe(false);
  });
});
