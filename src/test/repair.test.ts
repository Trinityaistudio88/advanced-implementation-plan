import { describe, expect, it } from "vitest";
import type { Definition, WorkflowNode } from "@/domain/workflow/graph";
import { unsafeRepair } from "@/domain/workflow/repair";

const gate: WorkflowNode = { id: "ok", type: "approval", label: "OK", config: { message: "?" } };
const send: WorkflowNode = {
  id: "send",
  type: "action",
  label: "Send",
  config: { tool: "browser.read", input: { url: "https://example.com" } },
};
const flow = (nodes: WorkflowNode[], edges: Definition["edges"] = []): Definition => ({
  schema: 1,
  trigger: { type: "manual" },
  nodes,
  edges,
});
const guarded = flow([gate, send], [{ from: "ok", to: "send", when: "success" }]);

describe("repair guard", () => {
  it("allows rewording", () => {
    expect(unsafeRepair(guarded, flow([{ ...gate, label: "Sure?" }, send], guarded.edges))).toEqual(
      [],
    );
  });
  it("refuses to route around an approval", () => {
    expect(unsafeRepair(guarded, flow([gate, send]))).toEqual(["approval_path_changed"]);
  });
  it("refuses to repeat an action", () => {
    const twice = flow([send, { ...send, id: "again" }]);
    expect(unsafeRepair(flow([send]), twice)).toEqual(["action_changed"]);
  });
});
