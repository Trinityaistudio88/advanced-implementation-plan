import { describe, it, expect } from "vitest";
import {
  inspectInteractiveArtifact,
  calculate,
  tableRows,
  INTERACTIVE_FORMAT,
} from "@/domain/interactive-artifact";
const base = { format: INTERACTIVE_FORMAT, title: "Report" };
const inspect = (data: unknown) => inspectInteractiveArtifact(JSON.stringify(data));
describe("declarative interactive artifacts", () => {
  it("filters and sorts a safe table without changing the source", () => {
    const r = inspect({
      ...base,
      kind: "table",
      columns: ["Item", "Qty"],
      rows: [
        ["B", 10],
        ["A", 2],
        ["Ab", 4],
      ],
    });
    expect(r.status).toBe("valid");
    if (r.status !== "valid" || r.artifact.kind !== "table") throw Error("expected table");
    expect(tableRows(r.artifact, "a", 1, true)).toEqual([
      ["Ab", 4],
      ["A", 2],
    ]);
    expect(r.artifact.rows[0]).toEqual(["B", 10]);
  });
  it("refuses unknown capabilities, duplicate columns, oversized tables and nonprimitive cells", () => {
    const table = {
      ...base,
      kind: "table",
      columns: ["Name"],
      rows: [["<img src=x onerror=alert(1)>"]],
    };
    expect(inspect(table).status).toBe("valid"); // inert text, never HTML
    expect(inspect({ ...table, script: "alert(1)" }).status).toBe("invalid");
    expect(inspect({ ...table, columns: ["Name", " name "] }).status).toBe("invalid");
    expect(inspect({ ...table, rows: Array.from({ length: 201 }, () => ["x"]) }).status).toBe(
      "invalid",
    );
    expect(inspect({ ...table, rows: [[{ url: "https://example.com" }]] }).status).toBe("invalid");
    expect(inspect({ unrelated: true }).status).toBe("not_interactive");
  });
  it("supports bounded calculations and inert checklists", () => {
    expect(calculate("product", [2, 3])).toBe(6);
    expect(calculate("ratio", [2, 0])).toBeNull();
    expect(calculate("difference", [9, 2])).toBe(7);
    expect(calculate("sum", [2, NaN])).toBeNull();
    expect(calculate("product", [1e9, 1e9])).toBeNull();
    expect(
      inspect({ ...base, kind: "checklist", items: [{ label: "Review", checked: false }] }).status,
    ).toBe("valid");
    expect(
      inspect({
        ...base,
        kind: "checklist",
        items: [{ label: "Review", checked: false, action: "payment" }],
      }).status,
    ).toBe("invalid");
    expect(
      inspect({
        ...base,
        kind: "calculator",
        operation: "eval",
        inputs: [
          { label: "a", value: 2 },
          { label: "b", value: 3 },
        ],
      }).status,
    ).toBe("invalid");
  });
});
