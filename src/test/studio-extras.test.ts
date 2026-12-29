import { describe, expect, it } from "vitest";
import { artifactFileName } from "@/domain/artifacts";
import { validate } from "@/domain/workflow/graph";
import { importN8n } from "@/domain/workflow/n8n";
import { parsePlugin, PLUGIN_FORMAT } from "@/domain/workflow/plugin";
import { proposeRollback } from "@/domain/workflow/skill-metrics";
import { TEMPLATES } from "@/domain/workflow/templates";

describe("templates", () => {
  it("are all publishable and cover five categories", () => {
    for (const t of TEMPLATES) expect([t.id, validate(t.definition)]).toEqual([t.id, []]);
    expect(new Set(TEMPLATES.map((t) => t.category)).size).toBe(5);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });
});

describe("n8n import", () => {
  const source = {
    name: "Flow",
    nodes: [
      { name: "Hook", type: "n8n-nodes-base.webhook" },
      {
        name: "Urgent?",
        type: "n8n-nodes-base.if",
        parameters: {
          conditions: {
            conditions: [
              {
                leftValue: "={{ $json.level }}",
                operator: { operation: "equals" },
                rightValue: "high",
              },
            ],
          },
        },
      },
      {
        name: "Page",
        type: "n8n-nodes-base.httpRequest",
        parameters: { url: "https://example.com/?api_key=abc" },
      },
      { name: "Code", type: "n8n-nodes-base.code", parameters: { jsCode: "secret()" } },
      { name: "Off", type: "n8n-nodes-base.set", disabled: true },
    ],
    connections: {
      Hook: { main: [[{ node: "Urgent?" }]] },
      "Urgent?": { main: [[{ node: "Page" }], [{ node: "Code" }]] },
    },
  };
  it("reports every node and turns unsupported ones into manual steps", () => {
    const out = importN8n(source)!;
    expect(out.report.map((r) => r.name).sort()).toEqual(source.nodes.map((n) => n.name).sort());
    expect(out.errors).toEqual([]);
    expect(out.definition.trigger.type).toBe("webhook");
    expect(out.definition.nodes.map((n) => n.type)).toEqual(["condition", "ask", "ask"]);
    // Neither code nor a key from the source reaches the imported definition.
    expect(JSON.stringify(out.definition)).not.toMatch(/secret\(\)|abc/);
  });
  it("refuses something that is not a workflow", () => {
    expect(importN8n({ nodes: "x" })).toBeNull();
    expect(importN8n({ ...source, nodes: [...source.nodes, source.nodes[0]] })).toBeNull();
    expect(importN8n({ ...source, connections: { Hook: { main: "invalid" } } })).toBeNull();
    expect(
      importN8n({ ...source, connections: { Hook: { main: [[{ node: "missing" }]] } } }),
    ).toBeNull();
    expect(importN8n({ ...source, connections: { Hook: null } })).toBeNull();
  });
});

describe("plugins, metrics and documents", () => {
  const skill = {
    format: "trinity.skill/1",
    name: "Read",
    description: "",
    definition: {
      schema: 1,
      trigger: { type: "manual" },
      nodes: [
        {
          id: "read",
          type: "action",
          label: "Read",
          config: { tool: "browser.read", input: { url: "https://example.com/" } },
        },
      ],
      edges: [],
    },
  };
  const plugin = {
    format: PLUGIN_FORMAT,
    key: "reader",
    name: "Reader",
    version: "1.0.0",
    publisher: "me",
    description: "",
    permissions: ["browser.read"],
    skills: [skill],
  };
  it("refuses undeclared tools and unknown fields", () => {
    expect(parsePlugin(plugin).ok).toBe(true);
    expect(parsePlugin({ ...plugin, permissions: [] })).toEqual({
      ok: false,
      error: "undeclared_permission",
    });
    expect(parsePlugin({ ...plugin, script: "x" }).ok).toBe(false);
  });
  it("proposes going back only with enough evidence", () => {
    const row = (version: number, completed: number, failed: number) => ({
      version,
      completed,
      failed,
      seconds: null,
      tokens: null,
    });
    expect(proposeRollback([row(1, 3, 0), row(2, 1, 2)])).toBe(1);
    expect(proposeRollback([row(1, 3, 0), row(2, 0, 1)])).toBeNull();
  });
  it("names downloads safely", () => {
    expect(artifactFileName("../a/b: c", "text/markdown")).toBe(".. a b c.md");
  });
});
