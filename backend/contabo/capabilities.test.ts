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
