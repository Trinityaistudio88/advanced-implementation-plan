import { actions } from "./actions";
import { scoped } from "./gateway";
import { expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { signingMessage } from "./plugin-provenance";
import type { PluginManifest } from "../../src/domain/workflow/plugin";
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

test("interactive documents validate their declared structure and keep historical MIME stable", async () => {
  const who = await fixture();
  const other = await fixture();
  const draft = {
    format: "trinity.artifact/1",
    title: "Report",
    kind: "table",
    columns: ["Amount"],
    rows: [[10]],
  };
  const path = "/v1/artifacts";
  const form = { name: "Interactive", mime: "application/json", content: JSON.stringify(draft) };
  const first = await call(artifacts, who, path, form);
  expect(first.status).toBe(201);
  expect(
    (
      await call(artifacts, who, path, {
        ...form,
        content: JSON.stringify({ ...draft, script: "alert(1)" }),
      })
    ).body.code,
  ).toBe("invalid_interactive_artifact");
  expect((await call(artifacts, who, path, { ...form, mime: "text/html" })).body.code).toBe(
    "artifact_type_changed",
  );
  expect((await call(artifacts, other, path + "/" + first.body.id)).status).toBe(404);
  const second = await call(artifacts, who, path, {
    ...form,
    content: JSON.stringify({ ...draft, rows: [[20]] }),
  });
  expect(second.body.version).toBe(2);
  const opened = await call(artifacts, who, path + "/" + first.body.id);
  expect(opened.body.versions).toHaveLength(2);
  expect(opened.body.artifact.mime).toBe("application/json");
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
  const install = async (m: object) => {
    const review = await call(plugins, who, "/v1/plugins/inspect", { manifest: m });
    return call(plugins, who, "/v1/plugins", {
      manifest: m,
      permissions: [],
      reviewDigest: review.body.reviewDigest,
    });
  };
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
  const pack = (permissions: string[]) => ({ ...manifest("1.0.0", [coded]), permissions });
  const inspect = (permissions: string[]) =>
    call(plugins, who, "/v1/plugins/inspect", { manifest: pack(permissions) });
  expect((await inspect([])).body.code).toBe("undeclared_permission");
  const reviewed = await inspect(["code.run"]);
  const installed = await call(plugins, who, "/v1/plugins", {
    manifest: pack(["code.run"]),
    permissions: ["code.run"],
    reviewDigest: reviewed.body.reviewDigest,
  });
  expect(installed.status).toBe(201);
});

test("disabling a package cancels its pinned runs and refuses new runs", async () => {
  const who = await fixture();
  const pkg = manifest("1.0.0", [skill("Pack skill", "hi")]);
  const reviewed = await call(plugins, who, "/v1/plugins/inspect", { manifest: pkg });
  const installed = await call(plugins, who, "/v1/plugins", {
    manifest: pkg,
    permissions: [],
    reviewDigest: reviewed.body.reviewDigest,
  });
  const [packSkill] = (await api(who, "/skills")).body.skills;
  const compiled = await api(who, `/skills/${packSkill.id}/compile`, {
    version: 1,
    definition: { schema: 1, trigger: { type: "manual" }, nodes: [], edges: [] },
  });
  const byName = await api(who, "/generate", { objective: "Use the Pack skill" });
  expect(byName.body.definition.skills).toEqual([{ id: packSkill.id, version: 1 }]);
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

test("skill assurance, stale proposal checks and non-destructive rollback", async () => {
  const who = await fixture();
  const saved = await api(who, "/skills", {
    name: "Assured",
    definition: note("Hello {{input.name}}"),
    examples: [{ name: "example", input: { name: "Ada" }, contains: "Ada" }],
  });
  const id = saved.body.id;
  const report = await api(who, "/skills/" + id + "/assurance");
  expect(report.body).toMatchObject({ version: 1, simulated: true, examplesFailed: [] });
  expect(report.body.contract.inferredPaths).toEqual(["input.name"]);
  const update = await api(who, "/skills/" + id + "/versions", {
    definition: note("Welcome {{input.name}}"),
    basedOn: 1,
  });
  expect(update.body.version).toBe(2);
  expect(
    (
      await api(who, "/skills/" + id + "/versions", {
        definition: note("Hi {{input.name}}"),
        basedOn: 1,
      })
    ).body.code,
  ).toBe("stale_skill_proposal");
  const rollback = await api(who, "/skills/" + id + "/rollback", {
    version: 1,
    expectedVersion: 2,
    confirm: true,
  });
  expect(rollback.body.version).toBe(3);
  expect(
    (await api(who, "/skills/" + id + "/versions")).body.versions.map(
      (v: { version: number }) => v.version,
    ),
  ).toEqual([3, 2, 1]);
});

test("private skill memory is consented, tenant isolated and readable only through a bound skill", async () => {
  const who = await fixture();
  const other = await fixture();
  const definition = {
    schema: 1,
    trigger: { type: "manual" },
    nodes: [
      {
        id: "read",
        type: "recall",
        label: "Read",
        config: { scope: "skill", query: "private zebra" },
      },
    ],
    edges: [],
  };
  const a = (await api(who, "/skills", { name: "A", definition })).body.id;
  const b = (await api(who, "/skills", { name: "B", definition })).body.id;
  expect((await api(who, "/skills/" + a + "/memory", { content: "private zebra" })).status).toBe(
    400,
  );
  expect(
    (await api(who, "/skills/" + a + "/memory", { content: "private zebra", consent: true }))
      .status,
  ).toBe(201);
  expect((await api(other, "/skills/" + a + "/memory")).status).toBe(404);
  expect((await api(who, "/skills/" + b + "/memory")).body.notes).toEqual([]);
  const compiled = await api(who, "/skills/" + a + "/compile", {
    version: 1,
    definition: { schema: 1, trigger: { type: "manual" }, nodes: [], edges: [] },
  });
  const flow = await publish(who, compiled.body.definition);
  const run = await runIt(who, flow.id);
  await tick(who);
  expect((await getRun(who, run.body.id)).run.state.read.output).toBe("private zebra");
  const [n] = (await api(who, "/skills/" + a + "/memory")).body.notes;
  expect((await api(who, "/skills/" + b + "/memory-delete", { id: n.id })).status).toBe(404);
  expect((await api(who, "/skills/" + a + "/memory-delete", { id: n.id })).status).toBe(200);
});

test("three identical published successful runs become a reviewable skill suggestion", async () => {
  const who = await fixture();
  const flow = await publish(who, doc);
  for (let i = 0; i < 3; i++) {
    await runIt(who, flow.id, { topic: "fixture" });
    await tick(who);
  }
  const result = await api(who, "/skills/suggestions");
  expect(result.body.suggestions).toHaveLength(1);
  expect(result.body.suggestions[0]).toMatchObject({ workflow_id: flow.id, completed: 3 });
  expect(result.body.automatic).toBe(false);
  expect((await api(who, "/skills")).body.skills).toEqual([]);
});

test("controlled model benchmark requires a priced preview and exact confirmation, persists evidence", async () => {
  const who = await fixture();
  const previous = Bun.env["TRINITY_MODEL_PRICES_JSON"];
  try {
    Bun.env["TRINITY_MODEL_PRICES_JSON"] = JSON.stringify({ m: { input: 1, output: 2 } });
    const prepared = await api(who, "/skills", {
      name: "Bench",
      definition: {
        schema: 1,
        trigger: { type: "manual" },
        nodes: [
          { id: "ai", type: "ai", label: "Answer", config: { instructions: "Answer exactly" } },
        ],
        edges: [],
      },
    });
    const id = prepared.body.id;
    const request = {
      benchmarkId: crypto.randomUUID(),
      version: 1,
      nodeId: "ai",
      models: ["m"],
      cases: [{ input: { text: "a" }, expected: "correct" }],
      maxCostMicros: 10000,
    };
    const path = "/skills/" + id;
    expect(
      (await api(who, path + "/benchmark-preview", { ...request, maxCostMicros: 0 })).body.code,
    ).toBe("benchmark_budget_exceeded");
    const preview = await api(who, path + "/benchmark-preview", request);
    expect(preview.body).toMatchObject({ code: "preview", calls: 1, externalTools: false });
    expect(prompts).toHaveLength(0);
    expect(
      (await api(who, path + "/benchmark-run", { ...request, confirm: true, digest: "changed" }))
        .body.code,
    ).toBe("benchmark_confirmation_required");
    answer(says("correct"));
    const result = await api(who, path + "/benchmark-run", {
      ...request,
      confirm: true,
      digest: preview.body.digest,
    });
    expect(result.body.status).toBe("completed");
    expect(result.body.models[0]).toMatchObject({
      model: "m",
      correct: 1,
      accuracy: 1,
      measuredCostMicros: 11,
    });
    expect(
      (
        await api(who, path + "/benchmark-run", {
          ...request,
          confirm: true,
          digest: preview.body.digest,
        })
      ).body.code,
    ).toBe("benchmark_duplicate_or_limited");
    expect(prompts).toHaveLength(1);
    expect((await api(who, path + "/benchmarks")).body.reports).toHaveLength(1);
    const other = await fixture();
    expect((await api(other, path + "/benchmarks")).status).toBe(404);
  } finally {
    if (previous === undefined) delete Bun.env["TRINITY_MODEL_PRICES_JSON"];
    else Bun.env["TRINITY_MODEL_PRICES_JSON"] = previous;
  }
});

test("package confirmation is bound to the inspected definition, not merely tool names", async () => {
  const who = await fixture();
  const original = manifest("1.0.0", [skill("Reviewed", "hello")]);
  const review = await call(plugins, who, "/v1/plugins/inspect", { manifest: original });
  expect(review.body).toMatchObject({ code: "review", execution: "declarative_only" });
  const changed = manifest("1.0.0", [skill("Reviewed", "changed")]);
  expect(
    (
      await call(plugins, who, "/v1/plugins", {
        manifest: changed,
        permissions: [],
        reviewDigest: review.body.reviewDigest,
      })
    ).body.code,
  ).toBe("permissions_not_confirmed");
  expect(await names(who)).toEqual([]);
  expect(
    (
      await call(plugins, who, "/v1/plugins", {
        manifest: original,
        permissions: [],
        reviewDigest: review.body.reviewDigest,
      })
    ).status,
  ).toBe(201);
});

test("dependency pins are tenant-local, exact and revoked transitively", async () => {
  const who = await fixture();
  const other = await fixture();
  const install = async (owner: Who, m: object) => {
    const review = await call(plugins, owner, "/v1/plugins/inspect", { manifest: m });
    return call(plugins, owner, "/v1/plugins", {
      manifest: m,
      permissions: [],
      reviewDigest: review.body.reviewDigest,
    });
  };
  const base = manifest("1.0.0", [skill("Base", "a")]);
  const first = await install(who, base);
  expect(first.status).toBe(201);
  const dependent = {
    ...manifest("1.0.0", [skill("Dependent", "b")]),
    key: "dependent",
    dependencies: [{ key: "pack", version: "1.0.0", digest: first.body.digest }],
  };
  expect((await install(other, dependent)).body.code).toBe("plugin_dependency_unavailable");
  expect(
    (
      await install(who, {
        ...dependent,
        dependencies: [{ ...dependent.dependencies[0], digest: "0".repeat(64) }],
      })
    ).body.code,
  ).toBe("plugin_dependency_unavailable");
  const second = await install(who, dependent);
  expect(second.status).toBe(201);
  const third = await install(who, {
    ...manifest("1.0.0", [skill("Third", "c")]),
    key: "third",
    dependencies: [{ key: "dependent", version: "1.0.0", digest: second.body.digest }],
  });
  expect(third.status).toBe(201);
  expect((await install(who, { ...base, version: "2.0.0" })).body.code).toBe(
    "plugin_dependency_in_use",
  );
  expect(
    (await call(plugins, who, "/v1/plugins/" + first.body.id + "/disable", {})).body
      .disabledPackages,
  ).toBe(3);
  expect(await names(who)).toEqual([]);
  expect(
    (await call(plugins, who, "/v1/plugins/" + second.body.id + "/enable", {})).body.code,
  ).toBe("plugin_dependency_unavailable");
  expect((await call(plugins, who, "/v1/plugins/" + first.body.id + "/enable", {})).status).toBe(
    200,
  );
  expect(await names(who)).toEqual(["Base"]);
});

test("signed publisher policy rejects tampering, unknown signers, direct skill edits and revoked trust", async () => {
  const who = await fixture();
  const previous = process.env["TRINITY_PLUGIN_TRUST_JSON"];
  const pair = generateKeyPairSync("ed25519");
  const publicKey = pair.publicKey
    .export({ type: "spki", format: "der" })
    .subarray(-32)
    .toString("hex");
  try {
    process.env["TRINITY_PLUGIN_TRUST_JSON"] = JSON.stringify({
      requireSigned: false,
      keys: [{ publisher: "me", keyId: "release", publicKey }],
    });
    const unsigned: PluginManifest = {
      ...manifest("1.0.0", [skill("Signed", "original")]),
      format: PLUGIN_FORMAT,
    };
    const signed: PluginManifest = {
      ...unsigned,
      signature: {
        keyId: "release",
        value: sign(
          null,
          Buffer.from(signingMessage(unsigned, "release")),
          pair.privateKey,
        ).toString("hex"),
      },
    };
    const inspect = (m: PluginManifest) =>
      call(plugins, who, "/v1/plugins/inspect", { manifest: m });
    expect((await inspect(unsigned)).body.provenance).toMatchObject({
      status: "blocked",
      reason: "plugin_signature_required",
    });
    expect((await inspect({ ...signed, description: "tampered" })).body.provenance.status).toBe(
      "blocked",
    );
    const reviewed = await inspect(signed);
    expect(reviewed.body.provenance).toEqual({ status: "verified", keyId: "release" });
    const installed = await call(plugins, who, "/v1/plugins", {
      manifest: signed,
      permissions: [],
      reviewDigest: reviewed.body.reviewDigest,
    });
    expect(installed.status).toBe(201);
    const saved = (await api(who, "/skills")).body.skills[0];
    expect(
      (
        await api(who, "/skills/" + saved.id + "/versions", {
          definition: skill("Signed", "changed").definition,
        })
      ).body.code,
    ).toBe("package_skill_read_only");
    const compiled = await api(who, "/skills/" + saved.id + "/compile", {
      version: saved.version,
      definition: { schema: 1, trigger: { type: "manual" }, nodes: [], edges: [] },
    });
    const flow = await publish(who, compiled.body.definition);
    const active = await runIt(who, flow.id);
    expect(active.status).toBeLessThan(300);
    await tick(who);
    expect((await getRun(who, active.body.id)).run.status).toBe("completed");
    process.env["TRINITY_PLUGIN_TRUST_JSON"] = JSON.stringify({ requireSigned: true, keys: [] });
    expect((await runIt(who, flow.id)).body.code).toBe("plugin_skill_revoked");
    const base = "/v1/plugins/" + installed.body.id;
    expect((await call(plugins, who, base + "/disable", {})).status).toBe(200);
    expect((await call(plugins, who, base + "/enable", {})).body.code).toBe(
      "plugin_signer_unknown",
    );
  } finally {
    if (previous === undefined) delete process.env["TRINITY_PLUGIN_TRUST_JSON"];
    else process.env["TRINITY_PLUGIN_TRUST_JSON"] = previous;
  }
});

test("marketplace admits only signed catalog releases and chooses numeric latest", async () => {
  const { marketplace, compareVersion } = await import("./marketplace");
  const pair = generateKeyPairSync("ed25519");
  const publicKey = pair.publicKey
    .export({ type: "spki", format: "der" })
    .subarray(-32)
    .toString("hex");
  const trust = JSON.stringify({
    requireSigned: false,
    keys: [{ publisher: "me", keyId: "release", publicKey }],
  });
  const release = (version: string): PluginManifest => {
    const m = {
      ...manifest(version, [skill("Catalog", "release")]),
      format: PLUGIN_FORMAT,
    } as PluginManifest;
    return {
      ...m,
      signature: {
        keyId: "release",
        value: sign(null, Buffer.from(signingMessage(m, "release")), pair.privateKey).toString(
          "hex",
        ),
      },
    };
  };
  const first = release("1.9.0"),
    latest = release("1.10.0");
  const result = marketplace(JSON.stringify([first, latest]), trust);
  expect(result.valid).toBe(true);
  expect(
    result.packages.filter((p) => p.source === "publisher").map((p) => p.manifest.version),
  ).toEqual(["1.10.0"]);
  expect(compareVersion("1.10.0", "1.9.0")).toBeGreaterThan(0);
  expect(
    marketplace(JSON.stringify([latest, { ...first, description: "tampered" }]), trust).valid,
  ).toBe(false);
  expect(marketplace(JSON.stringify([latest]), "{}").valid).toBe(false);
  expect(marketplace(JSON.stringify([latest, latest]), trust).valid).toBe(false);
  expect(marketplace(JSON.stringify([{ ...latest, signature: undefined }]), trust).valid).toBe(
    false,
  );
});

test("marketplace approval is scoped to the reviewed package graph and installs are idempotent", async () => {
  const who = await fixture(),
    other = await fixture();
  const a = manifest("1.0.0", [skill("Reviewed", "first")]),
    b = manifest("2.0.0", [skill("Reviewed", "second")]);
  const inspect = (m: object) => call(plugins, who, "/v1/plugins/inspect", { manifest: m });
  const install = (m: object, reviewDigest: string) =>
    call(plugins, who, "/v1/plugins", { manifest: m, permissions: [], reviewDigest });
  const stale = await inspect(b);
  const fresh = await inspect(a);
  const initial = await install(a, fresh.body.reviewDigest);
  expect(initial.status).toBe(201);
  expect((await install(b, stale.body.reviewDigest)).status).toBe(409);
  const path = "/v1/plugins/" + initial.body.id + "/review-version";
  expect((await call(plugins, other, path, { version: "1.0.0" })).status).toBe(404);
  expect((await call(plugins, who, path, { version: "1.0.0" })).body.currentVersion).toBe("1.0.0");
  const next = await inspect(b);
  expect((await install(b, next.body.reviewDigest)).status).toBe(201);
  const repeat = await inspect(b);
  expect((await install(b, repeat.body.reviewDigest)).body.code).toBe("already_installed");
});

test("integration directory reports current successful attempt evidence without exposing other tenants", async () => {
  const who = await fixture(),
    other = await fixture(),
    connectionId = crypto.randomUUID();
  const overview = async (owner: Who) =>
    (await (await actions(db, new Request("https://t/v1/actions"), owner, "/v1/actions"))!.json())
      .connections;
  await scoped(db, who, async (tx) => {
    await tx`INSERT INTO mcp_connections(id,customer_id,workspace_id,name,url,kind,status,tools)
      VALUES(${connectionId},${who.customer_id},${who.workspace_id},'Fixture','https://example.invalid','mcp','ready','[]'::jsonb)`;
  });
  expect((await overview(who))[0].last_success_id).toBeNull();
  const id = await scoped(db, who, async (tx) => {
    const [a] =
      await tx`INSERT INTO actions(customer_id,workspace_id,request_id,tool,input,risk,digest,status,attempt)
      VALUES(${who.customer_id},${who.workspace_id},${crypto.randomUUID()},'mcp.call',${JSON.stringify({ connectionId })}::text::jsonb,1,'fixture','completed',1) RETURNING id`;
    await tx`INSERT INTO action_evidence(action_id,customer_id,workspace_id,attempt,kind,content,sha256)
      VALUES(${a.id},${who.customer_id},${who.workspace_id},1,'text','fixture','x')`;
    return a.id;
  });
  expect((await overview(who))[0].last_success_id).toBe(id);
  expect(await overview(other)).toHaveLength(0);
  await scoped(
    db,
    who,
    async (tx) =>
      tx`UPDATE mcp_connections SET updated_at=now()+interval '1 second' WHERE id=${connectionId}`,
  );
  expect((await overview(who))[0].last_success_id).toBeNull();
});
