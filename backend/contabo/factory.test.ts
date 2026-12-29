import { expect, test } from "bun:test";
import { PLUGIN_FORMAT } from "../../src/domain/workflow/plugin";
import { artifacts } from "./artifacts";
import { plugins } from "./plugins";
import {
  api,
  db,
  fixture,
  getRun,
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

test("disabling a package cancels its pinned runs and refuses new runs", async () => {
  const who = await fixture();
  const installed = await call(plugins, who, "/v1/plugins", {
    manifest: manifest("1.0.0", [skill("Pack skill", "hi")]),
    permissions: [],
  });
  const [packSkill] = (await api(who, "/skills")).body.skills;
  const compiled = await api(who, `/skills/${packSkill.id}/compile`, {
    version: 1,
    definition: { schema: 1, trigger: { type: "manual" }, nodes: [], edges: [] },
  });
  const flow = await publish(who, compiled.body.definition);
  const started = await runIt(who, flow.id);
  expect(started.status).toBe(201);
  const other = await publish(who, doc);
  const unrelated = await runIt(who, other.id, { topic: "safe" });
  const base = "/v1/plugins/" + installed.body.id;
  const disabled = await call(plugins, who, base + "/disable", {});
  expect(disabled.body.cancelledRuns).toBe(1);
  expect((await getRun(who, started.body.id)).run.status).toBe("cancelled");
  expect((await runIt(who, flow.id)).body.code).toBe("plugin_skill_revoked");
  await tick(who);
  expect((await getRun(who, unrelated.body.id)).run.status).toBe("completed");
  await call(plugins, who, base + "/enable", {});
  expect((await runIt(who, flow.id)).status).toBe(201);
  expect((await getRun(who, started.body.id)).run.status).toBe("cancelled");
});
