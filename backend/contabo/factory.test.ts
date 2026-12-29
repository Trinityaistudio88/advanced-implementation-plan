import { expect, test } from "bun:test";
import { PLUGIN_FORMAT } from "../../src/domain/workflow/plugin";
import { artifacts } from "./artifacts";
import { plugins } from "./plugins";
import {
  api,
  db,
  fixture,
  getRun,
  prompts,
  publish,
  runIt,
  says,
  answer,
  setupStudioEnvironment,
  tick,
  type Who,
} from "./studio-testkit";

setupStudioEnvironment();

type Handler = typeof plugins;
const call = async (handler: Handler, who: Who, path: string, body?: object) => {
  const url = "https://t" + path;
  const res = (await handler(
    db,
    new Request(url, body ? { method: "POST", body: JSON.stringify(body) } : {}),
    who,
    path.split("?")[0]!,
  ))!;
  return { status: res.status, body: await res.json() };
};

const doc = {
  schema: 1 as const,
  trigger: { type: "manual" as const },
  nodes: [
    {
      id: "keep",
      type: "artifact" as const,
      label: "Save",
      config: { name: "Notes", content: "About {{input.topic}}" },
    },
  ],
  edges: [],
};

test("an automation writes versioned documents that only its tenant can read", async () => {
  const who = await fixture();
  const flow = await publish(who, doc);
  for (const topic of ["one", "one", "two"]) {
    const run = await runIt(who, flow.id, { topic });
    await tick(who);
    expect((await getRun(who, run.body.id)).run.status).toBe("completed");
  }
  const list = await call(artifacts, who, "/v1/artifacts?q=two");
  expect(list.body.artifacts).toHaveLength(1);
  // The repeated identical run added nothing.
  expect(list.body.artifacts[0].version).toBe(2);
  const id = list.body.artifacts[0].id;
  const other = await fixture();
  expect((await call(artifacts, other, "/v1/artifacts/" + id)).status).toBe(404);
  expect((await call(artifacts, other, "/v1/artifacts")).body.artifacts).toEqual([]);
  expect(
    (await call(artifacts, who, "/v1/artifacts", { name: "x", content: "y", mime: "image/png" }))
      .status,
  ).toBe(400);
});

const skill = (name: string, message: string) => ({
  format: "trinity.skill/1",
  name,
  description: "d",
  definition: {
    schema: 1,
    trigger: { type: "manual" },
    nodes: [{ id: "say", type: "notify", label: "Say", config: { message } }],
    edges: [],
  },
});
const manifest = (version: string, skills: object[]) => ({
  format: PLUGIN_FORMAT,
  key: "pack",
  name: "Pack",
  version,
  publisher: "me",
  description: "",
  permissions: [],
  skills,
});
const names = async (who: Who) =>
  (await api(who, "/skills")).body.skills.map((s: { name: string }) => s.name).sort();

test("packages install, update, roll back, switch off and never overwrite the owner's skills", async () => {
  const who = await fixture();
  const install = (m: object) =>
    call(plugins, who, "/v1/plugins", { manifest: m, permissions: [] });
  const first = await install(manifest("1.0.0", [skill("Alpha", "a")]));
  expect(first.status).toBe(201);
  expect((await install(manifest("1.0.0", [skill("Alpha", "changed")]))).body.code).toBe(
    "version_content_changed",
  );
  expect((await install(manifest("1.1.0", [skill("Beta", "b")]))).status).toBe(201);
  expect(await names(who)).toEqual(["Beta"]);
  const base = "/v1/plugins/" + first.body.id;
  expect((await call(plugins, who, base + "/rollback", { version: "1.0.0" })).status).toBe(200);
  expect(await names(who)).toEqual(["Alpha"]);
  await call(plugins, who, base + "/disable", {});
  expect(await names(who)).toEqual([]);
  await call(plugins, who, base + "/enable", {});
  expect(await names(who)).toEqual(["Alpha"]);

  await api(who, "/skills", { name: "Mine", definition: skill("Mine", "m").definition });
  const clash = await install(manifest("2.0.0", [skill("Gamma", "g"), skill("Mine", "x")]));
  expect(clash.body.code).toBe("skill_name_taken");
  // Nothing from the refused package stayed.
  expect(await names(who)).toEqual(["Alpha", "Mine"]);
});

test("a skill inserted into an automation is measured by version", async () => {
  const who = await fixture();
  const saved = await api(who, "/skills", {
    name: "Say",
    definition: skill("Say", "hi").definition,
  });
  const compiled = await api(who, `/skills/${saved.body.id}/compile`, {
    version: 1,
    definition: { schema: 1, trigger: { type: "manual" }, nodes: [], edges: [] },
  });
  expect(compiled.body.definition.skills).toEqual([{ id: saved.body.id, version: 1 }]);
  const flow = await publish(who, compiled.body.definition);
  await runIt(who, flow.id);
  await tick(who);
  const metrics = await api(who, `/skills/${saved.body.id}/metrics`);
  expect(metrics.body.versions[0]).toMatchObject({ version: 1, completed: 1, failed: 0 });
});

test("a draft from demonstrated steps says what was guessed and saves nothing", async () => {
  const who = await fixture();
  answer(
    says(
      JSON.stringify({
        name: "Demo",
        observed: ["a"],
        definition: {
          schema: 1,
          trigger: { type: "manual" },
          nodes: [
            { id: "a", type: "notify", label: "A", config: { message: "a" } },
            { id: "b", type: "notify", label: "B", config: { message: "b" } },
          ],
          edges: [{ from: "a", to: "b" }],
        },
      }),
    ),
  );
  const out = await api(who, "/generate", { objective: "1. send a", demonstration: true });
  expect(out.body.review.inferred).toEqual(["b"]);
  expect(out.body.review.dryRun.outcome).toBe("completed");
  expect((await api(who, "")).body.workflows).toEqual([]);
});

const note = (message: string, more: object[] = []) => ({
  schema: 1,
  trigger: { type: "manual" },
  nodes: [{ id: "say", type: "notify", label: "Say", config: { message } }, ...more],
  edges: more.length ? [{ from: "say", to: "page" }] : [],
});

test("an invalid draft is sent back once and only passing examples are offered", async () => {
  const who = await fixture();
  let asked = 0;
  answer(() =>
    says(
      asked++ === 0
        ? "not json"
        : JSON.stringify({
            name: "Hello",
            definition: note("Hello {{input.name}}"),
            examples: [
              { name: "good", input: { name: "Ada" }, contains: "Ada" },
              { name: "bad", input: {}, contains: "never written" },
            ],
          }),
    )(),
  );
  const out = await api(who, "/generate", { objective: "greet" });
  expect(out.body.review.corrected).toBe(true);
  expect(out.body.review.examples.map((e: { name: string }) => e.name)).toEqual(["good"]);
  expect(prompts[1]).toContain("was rejected");
});

test("an improvement must pass the saved examples and may not add tools", async () => {
  const who = await fixture();
  const saved = await api(who, "/skills", {
    name: "Greet",
    definition: note("Hello {{input.name}}"),
    examples: [{ name: "Ada", input: { name: "Ada" }, contains: "Ada" }],
  });
  const improve = (definition: object) => {
    answer(says(JSON.stringify({ definition })));
    return api(who, `/skills/${saved.body.id}/improve`, { goal: "warmer" });
  };
  expect((await improve(note("Hi there"))).body.code).toBe("skill_tests_failed");
  const reader = {
    id: "page",
    type: "action",
    label: "Read",
    config: { tool: "browser.read", input: { url: "https://example.com/" } },
  };
  expect((await improve(note("Hi {{input.name}}", [reader]))).body.code).toBe(
    "new_permissions_required",
  );
  const good = await improve(note("Welcome {{input.name}}"));
  expect(good.body).toMatchObject({ code: "ok", testsPassed: 1 });
  // Proposing saved nothing.
  expect((await api(who, "/skills")).body.skills[0].version).toBe(1);
});

test("a note private to one automation is invisible to every other search", async () => {
  const who = await fixture();
  const step = (id: string, type: string, config: object) => ({ id, type, label: id, config });
  const flow = (nodes: ReturnType<typeof step>[]) =>
    publish(who, { schema: 1, trigger: { type: "manual" }, nodes, edges: [] } as never);
  const done = async (id: string) => {
    const run = await runIt(who, id);
    await tick(who);
    return (await getRun(who, run.body.id)).run;
  };
  const writer = await flow([
    step("keep", "remember", { content: "zebra preference", scope: "automation" }),
  ]);
  const approve = async () => {
    const run = await runIt(who, writer.id);
    await tick(who);
    const state = (await getRun(who, run.body.id)).run.state;
    await api(who, `/runs/${run.body.id}/approve`, { node: "keep", digest: state.keep.ref });
  };
  await approve();
  const reader = await flow([step("find", "recall", { query: "zebra", scope: "automation" })]);
  const shared = await flow([step("find", "recall", { query: "zebra" })]);
  for (const other of [reader, shared])
    expect(JSON.stringify((await done(other.id)).state)).not.toContain("zebra preference");
});

test("code steps compute from their input and can reach nothing else", async () => {
  const who = await fixture();
  const flow = (code: string) =>
    publish(who, {
      schema: 1,
      trigger: { type: "manual" },
      nodes: [{ id: "calc", type: "code", label: "Calc", config: { code, input: "{{input.n}}" } }],
      edges: [],
    });
  const output = async (code: string, n = "21") => {
    const { id } = await flow(code);
    const run = await runIt(who, id, { n });
    await tick(who);
    return (await getRun(who, run.body.id)).run.state.calc;
  };
  expect((await output("return Number(input) * 2")).output).toBe("42");
  // Input that looks like code stays text.
  expect((await output("return input", '");return 1;//')).output).toBe('");return 1;//');
  for (const [code, error] of [
    ["while (true) {}", "code_failed"],
    ["return process.env", "code_failed"],
    ["return fetch('https://example.com')", "code_failed"],
  ])
    expect((await output(code!)).error).toBe(error);
  const hog = await output("const a=[];for(;;)a.push('x'.repeat(100000))");
  expect(hog.status).toBe("failed");
  expect((await output("return require('fs')")).status).toBe("failed");
});

test("a package that runs code must declare it", async () => {
  const who = await fixture();
  const coded = {
    ...skill("Calc", "x"),
    definition: {
      schema: 1,
      trigger: { type: "manual" },
      nodes: [{ id: "c", type: "code", label: "C", config: { code: "return 1" } }],
      edges: [],
    },
  };
  const install = (permissions: string[]) =>
    call(plugins, who, "/v1/plugins", {
      manifest: { ...manifest("1.0.0", [coded]), permissions },
      permissions,
    });
  expect((await install([])).body.code).toBe("undeclared_permission");
  expect((await install(["code.run"])).status).toBe(201);
});
