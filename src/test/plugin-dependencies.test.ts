import { describe, expect, it } from "vitest";
import {
  dependencyIssues,
  dependentClosure,
  type PackageState,
} from "../domain/workflow/plugin-dependencies";
const pkg = (key: string): PackageState => ({
  id: key,
  key,
  version: "1.0.0",
  digest: "a".repeat(64),
  enabled: true,
  dependencies: [],
});
const pin = (p: PackageState) => ({ key: p.key, version: p.version, digest: p.digest });
describe("plugin dependency graph", () => {
  it("fails closed on cycles, missing packages and digest drift", () => {
    const a = pkg("alpha"),
      b = pkg("beta"),
      c = pkg("gamma");
    a.dependencies = [pin(b)];
    b.dependencies = [pin(c)];
    c.dependencies = [pin(a)];
    expect(dependencyIssues(a, [b, c])).toEqual(["cycle:alpha"]);
    expect(dependencyIssues(a, [b])).toEqual(["unavailable:gamma"]);
    expect(dependencyIssues(a, [{ ...b, digest: "b".repeat(64) }, c])).toEqual([
      "pin_mismatch:beta",
    ]);
    expect(dependentClosure("alpha", [a, b, c]).map((p) => p.key)).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
  });
});
