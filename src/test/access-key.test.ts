import { describe, expect, it } from "vitest";
import { normalizeAccessKey } from "@/domain/access-key";

describe("access key shape", () => {
  it("forgives how a key is retyped", () => {
    expect(normalizeAccessKey(" tri abcde-fghjk mnpqr stvwx yzoil ")).toBe(
      "TRI-ABCDE-FGHJK-MNPQR-STVWX-YZ011",
    );
  });
  it("refuses anything else", () => {
    for (const bad of ["", "TRINITY-DEMO-PRO", "TRI-ABCDE", "TRI-" + "U".repeat(25), 7, null])
      expect(normalizeAccessKey(bad)).toBeNull();
  });
});
