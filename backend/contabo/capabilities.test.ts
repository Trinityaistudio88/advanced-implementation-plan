import { expect, test } from "bun:test";
import { capabilities } from "./capabilities";
import { db, fixture, publish, setupStudioEnvironment, template, type Who } from "./studio-testkit";

setupStudioEnvironment();

const call = async (
  who: Who,
  path: string,
  body?: object,
  get?: (url: string) => Promise<Response>,
) => {
  const url = "https://t" + path;
  const res = (await capabilities(
    db,
    new Request(url, body ? { method: "POST", body: JSON.stringify(body) } : {}),
    who,
    path.split("?")[0]!,
    get,
  ))!;
  return { status: res.status, body: await res.json() };
};

test("the registry shows each tenant only its own capabilities and honest statuses", async () => {
  const who = await fixture();
  await publish(who, template("urgent_triage"));
  const mine = await call(who, "/v1/capabilities");
  const byId = (id: string) =>
    mine.body.capabilities.find((c: { id: string }) => c.id.startsWith(id));
  expect(byId("workflow:")).toBeDefined();
  // A native model without a valid default configuration cannot claim readiness.
  const old = Bun.env["TRINITY_INFERENCE_URL"];
  try {
    delete Bun.env["TRINITY_INFERENCE_URL"];
    const unconfigured = await call(who, "/v1/capabilities");
    expect(
      unconfigured.body.capabilities.find((c: { id: string }) => c.id === "native:ai").status,
    ).toBe("not_connected");
  } finally {
    if (old !== undefined) Bun.env["TRINITY_INFERENCE_URL"] = old;
  }
  // Nothing has run, so nothing may claim to be verified.
  expect(mine.body.capabilities.some((c: { status: string }) => c.status === "verified")).toBe(
    false,
  );
  expect(byId("app:slack:").status).toBe("not_connected");
  expect(mine.body.catalog.find((i: { id: string }) => i.id === "github").status).toBe(
    "not_connected",
  );
  const other = await call(await fixture(), "/v1/capabilities");
  expect(other.body.capabilities.some((c: { id: string }) => c.id.startsWith("workflow:"))).toBe(
    false,
  );
});

test("known vulnerabilities are checked only on request and a silent database is not a pass", async () => {
  const who = await fixture();
  const sent: string[] = [];
  let answer = () => Response.json({ results: [{ vulns: [{ id: "GHSA-x" }] }, {}] });
  const get = async (url: string, body?: string) => {
    if (url.startsWith("https://api.osv.dev/")) {
      sent.push(body!);
      return answer();
    }
    if (url.endsWith("/contents")) return Response.json([{ name: "package.json" }]);
    if (url.endsWith("package.json"))
      return Response.json({
        content: btoa('{"dependencies":{"old":"^1.0.0","fine":"2.0.0"}}'),
      });
    return Response.json({ full_name: "a/b", pushed_at: new Date().toISOString() });
  };
  const ask = (vulnerabilities?: boolean) =>
    call(who, "/v1/capabilities/repository", { repository: "a/b", vulnerabilities }, get);
  expect((await ask()).body.vulnerabilities).toBeUndefined();
  expect(sent).toEqual([]);
  expect((await ask(true)).body.vulnerabilities).toEqual({
    status: "checked",
    checked: 2,
    skipped: 0,
    affected: [{ name: "old", version: "1.0.0", count: 1, ids: ["GHSA-x"] }],
  });
  expect(sent[0]).not.toContain("a/b");
  answer = () => new Response("down", { status: 503 });
  expect((await ask(true)).body.vulnerabilities.status).toBe("unavailable");
});

test("gap analysis and repository inspection change nothing and stay on GitHub", async () => {
  const who = await fixture();
  const gap = await call(who, "/v1/capabilities/analyze", { objective: "publish a video" });
  expect(gap.body.needs.map((n: { status: string }) => n.status)).toEqual(["missing", "missing"]);
  const asked: string[] = [];
  const get = async (url: string) => {
    asked.push(url);
    if (url.endsWith("/contents")) return Response.json([{ name: "package.json" }]);
    if (url.endsWith("package.json"))
      return Response.json({ content: btoa('{"dependencies":{"@modelcontextprotocol/sdk":"1"}}') });
    return Response.json({
      full_name: "a/b",
      license: { spdx_id: "MIT" },
      pushed_at: new Date().toISOString(),
    });
  };
  const out = await call(who, "/v1/capabilities/repository", { repository: "a/b" }, get);
  expect(out.body.assessment).toMatchObject({ strategy: "mcp_server", license: "compatible" });
  expect(asked.every((u) => u.startsWith("https://api.github.com/repos/a/b"))).toBe(true);
  expect(
    (await call(who, "/v1/capabilities/repository", { repository: "http://10.0.0.1/a" })).status,
  ).toBe(400);
});

test("source is searched only on request, from fixed hosts, and says how much was read", async () => {
  const who = await fixture();
  const asked: string[] = [];
  let treeOk = true;
  const get = async (url: string) => {
    asked.push(url);
    if (url.includes("/git/trees/"))
      return treeOk
        ? Response.json({
            tree: [
              { type: "blob", path: "run #1.js", size: 20 },
              { type: "blob", path: "gone.js", size: 20 },
              { type: "tree", path: "src" },
            ],
          })
        : new Response("", { status: 403 });
    if (url.endsWith("gone.js")) return new Response("", { status: 404 });
    if (url.startsWith("https://raw.githubusercontent.com/")) return new Response("eval(input)");
    if (url.endsWith("/contents")) return Response.json([]);
    return Response.json({ full_name: "a/b", pushed_at: new Date().toISOString() });
  };
  const ask = (source?: boolean) =>
    call(who, "/v1/capabilities/repository", { repository: "a/b", source }, get);
  expect((await ask()).body.source).toBeUndefined();
  expect(asked.some((u) => u.includes("/git/trees/"))).toBe(false);
  expect((await ask(true)).body.source).toEqual({
    status: "scanned",
    read: 1,
    eligible: 2,
    partial: true,
    findings: [{ rule: "builds_code_at_run_time", path: "run #1.js", line: 1 }],
  });
  expect(asked).toContain("https://raw.githubusercontent.com/a/b/HEAD/run%20%231.js");
  treeOk = false;
  expect((await ask(true)).body.source.status).toBe("unavailable");
});
