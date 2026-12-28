import { describe, expect, it } from "vitest";
import type { Definition } from "../domain/workflow/graph";
import { describeSkill, matchesSkill, parseBundle, toBundle } from "../domain/workflow/skill";

const definition: Definition = {
  schema: 1,
  trigger: { type: "manual" },
  maxTokens: 500,
  nodes: [
    {
      id: "page",
      type: "action",
      label: "Read",
      config: { tool: "browser.read", input: { url: "https://example.com/" } },
    },
    {
      id: "sum",
      type: "ai",
      label: "Summarise",
      config: { instructions: "For {{input.team}}", data: "{{steps.page.output}}" },
    },
  ],
  edges: [{ from: "page", to: "sum" }],
};

describe("skill manifest", () => {
  it("derives tools, risk, inputs and outputs from the definition", () => {
    expect(describeSkill(definition)).toMatchObject({
      steps: 2,
      tools: ["browser.read"],
      risk: 1,
      modelSteps: 1,
      tokenLimit: 500,
      inputs: ["input.team"],
      outputs: [{ step: "sum", type: "ai" }],
      actions: [{ step: "page", input: { url: "https://example.com/" } }],
    });
  });

  it("searches name, description and tools", () => {
    const skill = {
      name: "Audit",
      description: "Weekly repo",
      manifest: describeSkill(definition),
    };
    expect(matchesSkill(skill, "weekly browser")).toBe(true);
    expect(matchesSkill(skill, "weekly mail")).toBe(false);
    expect(matchesSkill(skill, "  ")).toBe(true);
  });

  it("reads only the four known fields from a file", () => {
    const bundle = toBundle("A", "B", definition);
    expect(parseBundle(bundle)).toEqual({ name: "A", description: "B", definition });
    expect(parseBundle({ ...bundle, grant: true })).toBeNull();
    expect(parseBundle({ ...bundle, format: "x" })).toBeNull();
    expect(parseBundle([bundle])).toBeNull();
  });
});
