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
        : { sha: "f", html_url: "https://github.test/pull/1" };
    return { status: status(method, path), json };
  };
  return { calls, call };
}
const args = { owner: "o", repo: "r", path: "src/a.ts", content: "fixed", title: "Fix" };

test("a pull request goes to a new branch and is never merged", async () => {
  const { calls, call } = github(() => 200);
  expect(await COMPOSITES["github.open_pull_request"]!(call, args)).toContain("pull/1");
  expect(calls.map((c) => c.split(" ")[0])).toEqual(["GET", "GET", "POST", "GET", "PUT", "POST"]);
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
