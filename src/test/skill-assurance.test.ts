import { describe, expect, it } from "vitest";
import type { Definition } from "../domain/workflow/graph";
import {
  assurance,
  improvementProblems,
  regressionChanges,
  skillContract,
} from "../domain/workflow/skill-assurance";
import { insert, emptyDefinition } from "../domain/workflow/edit";

const plain: Definition = {
  schema: 1,
  trigger: { type: "manual" },
  maxTokens: 500,
  inputs: [{ name: "topic", type: "text" }],
  nodes: [
    { id: "say", type: "format", label: "Say", config: { template: "Hello {{input.topic}}" } },
  ],
  edges: [],
};

describe("skill assurance", () => {
  it("derives contracts and synthetic regression checks without external calls", () => {
    expect(skillContract(plain)).toMatchObject({
      inputs: [{ name: "topic", type: "text", required: true }],
      inferredPaths: [],
      outputs: [{ step: "say", type: "text" }],
      maxTokens: 500,
    });
    expect(assurance(plain, 0)).toMatchObject({
      simulated: true,
      deficiencies: ["no_owner_examples"],
      inputChecks: [{ name: "topic", missingRejected: true }],
    });
    const next = structuredClone(plain);
    next.nodes[0]!.config["template"] = "Welcome {{input.topic}}";
    expect(improvementProblems(plain, next)).toEqual([]);
    expect(regressionChanges(plain, next)).toEqual([]);
    next.maxTokens = 501;
    expect(improvementProblems(plain, next)).toContain("execution_boundary_changed");
  });

  it("does not allow new destinations, approval paths or protected upstream changes", () => {
    const protectedFlow: Definition = {
      ...plain,
      nodes: [
        ...plain.nodes,
        { id: "approve", type: "approval", label: "Approve", config: { message: "Approve" } },
        {
          id: "read",
          type: "action",
          label: "Read",
          config: { tool: "browser.read", input: { url: "https://example.com/" } },
        },
      ],
      edges: [
        { from: "say", to: "approve" },
        { from: "approve", to: "read" },
      ],
    };
    const next = structuredClone(protectedFlow);
    next.nodes[2]!.config["input"] = { url: "https://different.example.com/" };
    expect(improvementProblems(protectedFlow, next)).toContain("protected_step_changed:read");
    const rewired = structuredClone(protectedFlow);
    rewired.edges = [
      { from: "say", to: "approve" },
      { from: "say", to: "read" },
    ];
    expect(improvementProblems(protectedFlow, rewired)).toContain("execution_boundary_changed");
    const upstream = structuredClone(protectedFlow);
    upstream.nodes[0]!.config["template"] = "Different";
    expect(improvementProblems(protectedFlow, upstream)).toContain("protected_step_changed:say");
  });

  it("compilation preserves inputs and rejects incompatible types", () => {
    expect(insert(emptyDefinition(), plain).inputs).toEqual(plain.inputs);
    const conflict = { ...emptyDefinition(), inputs: [{ name: "topic", type: "number" as const }] };
    expect(insert(conflict, plain)).toBe(conflict);
  });
});
