import { describe, expect, it } from "vitest";
import { rankFocus, reviewMemory } from "@/domain/personal-intelligence";
describe("personal intelligence contracts", () => {
  it("uses explicit contradictions, exact normalized duplicates and only visible notes", () => {
    const notes = [
      { id: "a", content: " Morning   Walk " },
      { id: "b", content: "morning walk" },
      { id: "c", content: "night walk" },
    ];
    const result = reviewMemory(notes, [
      { id: "1", source_id: "b", target_id: "c", relation: "contradicts" },
      { id: "2", source_id: "a", target_id: "foreign", relation: "contradicts" },
    ]);
    expect(result.map((x) => [x.sourceId, x.targetId, x.reason])).toEqual([
      ["b", "c", "contradiction"],
      ["a", "b", "duplicate"],
    ]);
    expect(notes[0]?.content).toBe(" Morning   Walk ");
  });
  it("prioritizes overdue and imminent deadlines, approvals, upcoming and unscheduled items", () => {
    const now = new Date("2026-12-31T00:00:00Z"),
      day = 86400000;
    const task = (id: string, offset: number | null) => ({
      id,
      title: id,
      created_at: now,
      due_at: offset === null ? null : new Date(now.getTime() + offset * day),
    });
    expect(
      rankFocus(
        [
          task("later", 8),
          task("unscheduled", null),
          task("week", 3),
          task("today", 0.5),
          task("overdue", -1),
        ],
        [{ id: "approve", title: "approval", created_at: now }],
        now,
      ).map((x) => x.reason),
    ).toEqual(["overdue", "due_today", "approval", "due_week", "unscheduled"]);
  });
  it("bounds review and focus results even with many records", () => {
    const notes = Array.from({ length: 120 }, (_, i) => ({ id: String(i), content: "same" }));
    expect(reviewMemory(notes, [])).toHaveLength(20);
    expect(
      rankFocus(
        [],
        notes.map((n) => ({ id: n.id, title: n.content, created_at: "2026-12-31" })),
        new Date("2026-12-31"),
      ),
    ).toHaveLength(10);
  });
});
