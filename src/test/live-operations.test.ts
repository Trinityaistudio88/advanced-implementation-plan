import { describe, expect, it } from "vitest";
import { parseOperationUpdate, summarizeOperations } from "@/domain/live-operations";
const base = { id: "12345678-abcd-1234-abcd-123456789012", scope: "personal" };
describe("live operation updates", () => {
  it("normalizes verified edits and allows explicit date removal", () => {
    expect(
      parseOperationUpdate({ ...base, title: "  A task ", dueAt: null, completed: false }),
    ).toEqual({ ...base, title: "A task", dueAt: null, completed: false });
  });
  it("rejects empty edits, identity overrides, invalid dates and nonboolean completion", () => {
    for (const patch of [
      {},
      { workspace_id: "other" },
      { kind: "goal" },
      { title: " " },
      { title: "a".repeat(381) },
      { dueAt: "bad" },
      { completed: "false" },
      { scope: "all", completed: true },
      { id: "invalid", completed: true },
    ])
      expect(parseOperationUpdate({ ...base, ...patch })).toBeNull();
  });
  it("counts only open items due at or before now", () => {
    const row = {
      id: base.id,
      scope: "personal" as const,
      kind: "task" as const,
      title: "Task",
      completed_at: null,
      due_at: null,
    };
    expect(
      summarizeOperations(
        [
          row,
          { ...row, due_at: "2026-01-01T00:00:00Z" },
          { ...row, due_at: "2026-01-01T00:00:00Z", completed_at: "2026-01-02T00:00:00Z" },
        ],
        Date.parse("2026-01-02T00:00:00Z"),
      ),
    ).toEqual({ open: 2, overdue: 1, completed: 1 });
  });
});
