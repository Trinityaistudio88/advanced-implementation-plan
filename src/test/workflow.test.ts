import { describe, expect, it } from "vitest";
import {
  advance,
  interpolate,
  nextRun,
  simulate,
  validate,
  type Definition,
} from "../domain/workflow/graph";
import {
  addNode,
  connect,
  diff,
  emptyDefinition,
  insert,
  layout,
  removeNode,
} from "../domain/workflow/edit";
import { TEMPLATES } from "../domain/workflow/templates";

const flow = (nodes: Definition["nodes"], edges: Definition["edges"] = []): Definition => ({
  schema: 1,
  trigger: { type: "manual" },
  nodes,
  edges,
});
const note = (id: string) => ({ id, type: "notify" as const, label: id, config: { message: id } });

describe("workflow definitions", () => {
  it("ships only valid templates", () => {
    for (const t of TEMPLATES) expect(validate(t.definition), t.id).toEqual([]);
  });
  it("rejects loops, dangling links and templated destinations", () => {
    const loop = flow(
      [note("a"), note("b")],
      [
        { from: "a", to: "b" },
        { from: "b", to: "a" },
      ],
    );
    expect(validate(loop)).toContain("cycle");
    expect(validate(flow([note("a")], [{ from: "a", to: "z" }]))).toContain("dangling_edge");
    const exfiltrate = flow([
      {
        id: "a",
        type: "action",
        label: "a",
        config: { tool: "browser.read", input: { url: "https://x.test/?q={{input.secret}}" } },
      },
    ]);
    expect(validate(exfiltrate)).toContain("a:destination_must_be_fixed");
  });
  it("cannot read object internals through a template", () => {
    expect(
      interpolate("{{input.constructor.name}}{{input.__proto__}}", { input: {}, steps: {} }),
    ).toBe("");
  });
  it("simulates parallel branches, joins and failure paths without doing anything", () => {
    const d = flow(
      [note("a"), note("b"), note("c"), note("join"), note("rescue")],
      [
        { from: "a", to: "b" },
        { from: "a", to: "c" },
        { from: "b", to: "join" },
        { from: "c", to: "join" },
        { from: "c", to: "rescue", when: "failure" },
      ],
    );
    expect(simulate(d, {}).outcome).toBe("completed");
    const broken = simulate(d, {}, {}, ["c"]);
    expect(broken.simulated).toBe(true);
    expect(broken.trace.find((s) => s.id === "rescue")?.status).toBe("completed");
  });
});

describe("schedules", () => {
  it("keeps the local hour across a daylight saving change", () => {
    const daily = { at: "07:00", timezone: "America/New_York", days: [0, 1, 2, 3, 4, 5, 6] };
    expect(nextRun(daily, new Date("2027-03-13T13:00:00Z")).toISOString()).toBe(
      "2027-03-14T11:00:00.000Z",
    );
    expect(nextRun(daily, new Date("2027-03-12T13:00:00Z")).toISOString()).toBe(
      "2027-03-13T12:00:00.000Z",
    );
  });
  it("skips days that are not selected", () => {
    const weekdays = { at: "09:30", timezone: "America/Bogota", days: [1, 2, 3, 4, 5] };
    expect(nextRun(weekdays, new Date("2027-01-02T00:00:00Z")).toISOString()).toBe(
      "2027-01-04T14:30:00.000Z",
    );
  });
});

describe("workflow editing", () => {
  it("adds, connects and removes without ever creating a loop", () => {
    let d = addNode(addNode(emptyDefinition(), "ai", "A"), "notify", "B");
    d = connect(d, "ai_1", "notify_1");
    expect(connect(d, "notify_1", "ai_1")).toBe(d);
    expect(layout(d)["notify_1"]!.x).toBeGreaterThan(layout(d)["ai_1"]!.x);
    expect(removeNode(d, "ai_1").edges).toEqual([]);
  });
});

describe("reuse and review", () => {
  it("copies a saved block under fresh ids and rewrites its references", () => {
    const block = TEMPLATES.find((t) => t.id === "morning_briefing")!.definition;
    const once = insert(emptyDefinition(), block);
    const twice = insert(once, block, "send");
    expect(twice.nodes.map((n) => n.id)).toEqual(["brief", "send", "brief_2", "send_2"]);
    expect(twice.nodes[3]!.config["message"]).toBe("{{steps.brief_2.output}}");
    expect(validate(twice)).toEqual([]);
    expect(diff(once, twice)).toMatchObject({ added: ["brief_2", "send_2"], removed: [] });
  });
});

describe("production admission", () => {
  it("rejects reserved IDs, unsupported tools, and unbound references", () => {
    expect(validate(flow([note("constructor")]))).toContain("invalid_node_id");
    const action = {
      id: "a",
      type: "action" as const,
      label: "a",
      config: {
        tool: "shell",
        input: { url: "https://example.com/" },
      },
    };
    expect(validate(flow([action]))).toContain("a:unknown_tool");
    expect(
      validate(flow([note("a"), { ...note("b"), config: { message: "{{steps.a.output}}" } }])),
    ).toContain("b:unbound_reference");
  });
  it("disallows unbudgeted nested agent work inside a capped graph", () => {
    const d = { ...TEMPLATES.find((t) => t.id === "research_report")!.definition, maxTokens: 1000 };
    expect(validate(d)).toContain("team:delegated_budget_not_supported");
  });
  it("does not classify an ambiguous effect as successful after a recovery branch", () => {
    const d = flow([note("a"), note("rescue")], [{ from: "a", to: "rescue", when: "failure" }]);
    expect(
      advance(d, {
        a: { status: "failed", error: "reconciliation_required" },
        rescue: { status: "completed" },
      }).outcome,
    ).toBe("failed");
  });
  it("skips a nonexistent DST hour, and fires an ambiguous hour only once", () => {
    const daily = { at: "02:30", timezone: "America/New_York", days: [0, 1, 2, 3, 4, 5, 6] };
    expect(nextRun(daily, new Date("2027-03-14T05:00:00Z")).toISOString()).toBe(
      "2027-03-15T06:30:00.000Z",
    );
    const fall = { ...daily, at: "01:30" };
    expect(nextRun(fall, new Date("2027-11-07T04:00:00Z")).toISOString()).toBe(
      "2027-11-07T05:30:00.000Z",
    );
    expect(nextRun(fall, new Date("2027-11-07T05:31:00Z")).toISOString()).toBe(
      "2027-11-08T06:30:00.000Z",
    );
  });
});

describe("skill compilation safety", () => {
  it("preserves the stricter budget and refuses an invalid anchor", () => {
    const block = {
      ...TEMPLATES.find((t) => t.id === "morning_briefing")!.definition,
      maxTokens: 700,
    };
    const target = { ...emptyDefinition(), maxTokens: 500 };
    expect(insert(target, block).maxTokens).toBe(500);
    expect(insert(emptyDefinition(), block).maxTokens).toBe(700);
    expect(insert(target, block, "missing")).toBe(target);
  });
});
