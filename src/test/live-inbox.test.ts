import { describe, expect, it } from "vitest";
import { projectActivity } from "@/domain/live-inbox";
describe("live activity history", () => {
  it("merges separate record kinds in descending chronological order", () => {
    const data = {
      plans: [
        { id: "a", title: "Plan", status: "approved" as const, created_at: "2026-12-01T00:00:00Z" },
      ],
      completed: [{ id: "a", title: "Task", completed_at: "2026-12-03T00:00:00Z" }],
      runs: [{ id: "a", title: "Routine", executed_at: "2026-12-02T00:00:00Z" }],
    };
    expect(projectActivity(data).map((row) => [row.id, row.kind])).toEqual([
      ["item:a", "completed"],
      ["run:a", "routine"],
      ["plan:a", "approved"],
    ]);
  });
  it("limits history to the newest 100 records", () => {
    const runs = Array.from({ length: 120 }, (_, i) => ({
      id: String(i),
      title: "Run",
      executed_at: new Date(i * 60000).toISOString(),
    }));
    const rows = projectActivity({ plans: [], completed: [], runs });
    expect(rows).toHaveLength(100);
    expect(rows[0]?.id).toBe("run:119");
  });
});
