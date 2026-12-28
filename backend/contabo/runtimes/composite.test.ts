import { expect, test } from "bun:test";
import { COMPOSITES, type Call } from "./composite";

function github(status: (method: string, path: string) => number) {
  const calls: string[] = [];
  const call: Call = async (method, path) => {
    calls.push(`${method} ${path}`);
    const json = path.endsWith("/repos/o/r")
      ? { default_branch: "main" }
      : path.includes("/git/ref/")
        ? { object: { sha: "s" } }
        : { sha: "f", content: btoa("old"), html_url: "https://github.test/pull/1" };
    return { status: status(method, path), json };
  };
  return { calls, call };
}
const args = { owner: "o", repo: "r", path: "src/a.ts", content: "fixed", title: "Fix" };

test("a pull request goes to a new branch and is never merged", async () => {
  const { calls, call } = github(() => 200);
  expect(await COMPOSITES["github.open_pull_request"]!(call, args)).toContain("pull/1");
  expect(calls.map((c) => c.split(" ")[0])).toEqual(["GET", "GET", "GET", "POST", "PUT", "POST"]);
  expect(calls.some((c) => c.includes("merge"))).toBe(false);
});

test("a failure after writing is reported as uncertain, before writing as refused", async () => {
  const late = github((method) => (method === "PUT" ? 422 : 200));
  await expect(COMPOSITES["github.open_pull_request"]!(late.call, args)).rejects.toMatchObject({
    effectsPossible: true,
  });
  const early = github((method) => (method === "GET" ? 404 : 200));
  await expect(COMPOSITES["github.open_pull_request"]!(early.call, args)).rejects.toMatchObject({
    effectsPossible: false,
  });
});

test("several files share one branch, and an unchanged proposal writes nothing", async () => {
  const open = COMPOSITES["github.open_pull_request"]!;
  const two = github(() => 200);
  await open(two.call, { ...args, path2: "src/b.ts", content2: "also" });
  expect(two.calls.filter((c) => c.startsWith("PUT"))).toHaveLength(2);
  expect(two.calls.filter((c) => c.includes("/git/refs"))).toHaveLength(1);
  const same: string[] = [];
  const call: Call = async (method, path) => {
    same.push(method);
    const json = path.includes("/contents/")
      ? { sha: "f", content: btoa("fixed") }
      : { default_branch: "main", object: { sha: "s" } };
    return { status: 200, json };
  };
  await expect(open(call, args)).rejects.toMatchObject({ code: "nothing_to_change" });
  expect(same.every((m) => m === "GET")).toBe(true);
});
