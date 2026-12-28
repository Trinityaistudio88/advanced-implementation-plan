import { describe, expect, it } from "vitest";
import { validate } from "@/domain/workflow/graph";
import { formatInputs, inputProblems, parseInputs } from "@/domain/workflow/inputs";

const nodes = [{ id: "a", type: "notify", label: "A", config: { message: "hi" } }];

describe("automation inputs", () => {
  it("round-trips the editor text and rejects bad names and types", () => {
    const fields = parseInputs("email, amount:number")!;
    expect(formatInputs(fields)).toBe("email, amount:number");
    expect(parseInputs("")).toEqual([]);
    expect(parseInputs("a, a")).toBeNull();
    expect(parseInputs("when:date")).toBeNull();
    expect(parseInputs("two words")).toBeNull();
  });
  it("names what is missing or of the wrong type", () => {
    const fields = parseInputs("email, amount:number, urgent:boolean")!;
    expect(inputProblems(fields, { email: " ", amount: "5" })).toEqual([
      "email",
      "amount",
      "urgent",
    ]);
    expect(inputProblems(fields, { email: "a@b.co", amount: 0, urgent: false })).toEqual([]);
    expect(inputProblems(parseInputs("constructor")!, {})).toEqual(["constructor"]);
  });
  it("refuses required values on a trigger that cannot supply them", () => {
    const definition = {
      schema: 1,
      trigger: { type: "schedule", schedule: { at: "08:00", timezone: "UTC", days: [1] } },
      nodes,
      edges: [],
      inputs: [{ name: "email", type: "text" }],
    };
    expect(validate(definition)).toContain("inputs_need_manual_or_event");
    expect(validate({ ...definition, trigger: { type: "manual" } })).toEqual([]);
  });
});
