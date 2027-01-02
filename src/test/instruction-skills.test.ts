import { describe, expect, it } from "vitest";
import { parseSkillFile, toSkillFile } from "@/domain/skills/format";
import { SKILL_LIBRARY } from "@/domain/skills/library";
import { pickSkills, skillPrompt } from "@/domain/skills/select";

const own = (name: string) => ({ name, description: "d", instructions: "Do it." });

describe("SKILL.md files", () => {
  it("round-trips every library skill", () => {
    for (const s of SKILL_LIBRARY) {
      const file = { name: s.name, description: s.description.en, instructions: s.instructions };
      expect(parseSkillFile(toSkillFile(file))).toEqual({ ok: true, skill: file, ignored: [] });
    }
    expect(new Set(SKILL_LIBRARY.map((s) => s.name)).size).toBe(SKILL_LIBRARY.length);
  });
  it("reads Claude's format and reports what it ignores", () => {
    const result = parseSkillFile(
      "---\r\nname: my-skill\r\ndescription: >\r\n  Use for\r\n  reports.\r\nallowed-tools: Bash\r\n---\r\nBody",
    );
    expect(result).toEqual({
      ok: true,
      skill: { name: "my-skill", description: "Use for reports.", instructions: "Body" },
      ignored: ["allowed-tools"],
    });
  });
  it.each([
    ["no frontmatter", "invalid_skill_file"],
    ["---\nname: Bad Name\ndescription: d\n---\nx", "invalid_name"],
    ["---\nname: ok\n---\nx", "invalid_description"],
    ["---\nname: ok\ndescription: d\n---\n   ", "invalid_instructions"],
    [`---\nname: ok\ndescription: d\n---\n${"x".repeat(6001)}`, "invalid_instructions"],
  ])("refuses %#", (text, error) => expect(parseSkillFile(text)).toEqual({ ok: false, error }));
});

describe("choosing skills by plan", () => {
  it("brings in a matching skill in either language", () => {
    expect(pickSkills("Please plan my day", "essential", []).map((s) => s.name)).toEqual([
      "daily-planner",
    ]);
    expect(pickSkills("Ayúdame a decidir esto", "essential", [])[0]?.name).toBe("decision-helper");
    expect(pickSkills("What is two plus two", "omni", [])).toEqual([]);
  });
  it("never gives a lower plan a higher skill, even by name", () => {
    expect(pickSkills("/board-advisor review my strategy", "pro", [])).toEqual([]);
    expect(pickSkills("/board-advisor review my strategy", "omni", [])[0]?.name).toBe(
      "board-advisor",
    );
  });
  it("caps skills per answer and the owner's skills by plan", () => {
    const request = "plan my day, write an email and take meeting notes";
    expect(pickSkills(request, "essential", [])).toHaveLength(1);
    expect(pickSkills(request, "omni", [])).toHaveLength(3);
    const mine = ["a", "b", "c", "d"].map(own);
    expect(pickSkills("/d", "essential", mine)).toEqual([]);
    expect(pickSkills("/d", "pro", mine)).toHaveLength(1);
  });
  it("states that skills carry no authority", () => {
    expect(skillPrompt([])).toBe("");
    expect(skillPrompt([own("x")])).toContain("no tools, permissions or authority");
  });
});
