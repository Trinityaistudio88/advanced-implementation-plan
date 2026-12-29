import { describe, expect, it } from "vitest";
import { buildHermesRequest, hermesOrigin, hermesStartAllowed } from "../domain/actions/hermes";

const base = "https://hermes.example.com";

describe("Hermes fixed remote API", () => {
  it("accepts only an HTTPS origin and fixed argument shapes", () => {
    expect(hermesOrigin(base + "/")).toBe(base);
    expect(hermesOrigin(base + "/v1")).toBeNull();
    expect(hermesOrigin("http://hermes.example.com")).toBeNull();
    expect(buildHermesRequest(base, "start", { input: "Review notes" })).toEqual({
      url: base + "/v1/runs",
      method: "POST",
      body: { input: "Review notes" },
    });
    expect(buildHermesRequest(base, "start", { input: "x", model: "other" })).toBeNull();
    expect(buildHermesRequest(base, "start", { input: "x".repeat(3001) })).toBeNull();
    expect(buildHermesRequest(base, "status", { run_id: "../other" })).toBeNull();
    expect(buildHermesRequest(base, "stop", { run_id: "run_abc" })).toEqual({
      url: base + "/v1/runs/run_abc/stop",
      method: "POST",
    });
    expect(buildHermesRequest(base, "capabilities", {})).toEqual({
      url: base + "/v1/capabilities",
      method: "GET",
    });
  });

  it("requires both operator authorization values and exact origin", () => {
    expect(hermesStartAllowed("a", base, undefined, base)).toBe(false);
    expect(hermesStartAllowed("a", base, "a", undefined)).toBe(false);
    expect(hermesStartAllowed("b", base, "a", base)).toBe(false);
    expect(hermesStartAllowed("a", base, "a", base + ".evil.com")).toBe(false);
    expect(hermesStartAllowed("a", base, "a", base + "/")).toBe(true);
  });
});
