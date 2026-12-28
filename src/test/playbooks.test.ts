import { describe, expect, it } from "vitest";
import { buildRequest } from "@/domain/actions/connectors";
import { validate } from "@/domain/workflow/graph";
import { morningBriefing, repairPullRequest } from "@/domain/workflow/playbooks";

const id = "11111111-1111-1111-1111-111111111111";

describe("ready-made automations", () => {
  it("are valid drafts with and without a repository", () => {
    const base = { googleId: id, at: "07:00", timezone: "America/Bogota" };
    expect(validate(morningBriefing(base))).toEqual([]);
    expect(
      validate(morningBriefing({ ...base, github: { connectionId: id, owner: "o", repo: "r" } })),
    ).toEqual([]);
    expect(
      validate(
        repairPullRequest({
          connectionId: id,
          owner: "o",
          repo: "r",
          paths: ["a.ts", "b.ts", "c.ts"],
          problem: "p",
        }),
      ),
    ).toEqual([]);
  });
  it("never writes repository automation, escapes the repository or commits cut text", () => {
    const request = (path: string, content = "x") =>
      buildRequest("github", "open_pull_request", {
        owner: "o",
        repo: "r",
        path,
        content,
        title: "t",
      });
    expect(request("src/a.ts")).not.toBeNull();
    for (const path of [".github/workflows/x.yml", "../a", "a//b", "/etc"])
      expect(request(path), path).toBeNull();
    expect(request("src/a.ts", "x".repeat(4000))).toBeNull();
    const two = (more: Record<string, string>) =>
      buildRequest("github", "open_pull_request", {
        owner: "o",
        repo: "r",
        path: "a.ts",
        content: "x",
        title: "t",
        ...more,
      });
    expect(two({ path2: "b.ts", content2: "y" })).not.toBeNull();
    expect(two({ path2: "a.ts", content2: "y" })).toBeNull();
    expect(two({ path2: ".github/x.yml", content2: "y" })).toBeNull();
    expect(two({ content2: "y" })).toBeNull();
  });
});
