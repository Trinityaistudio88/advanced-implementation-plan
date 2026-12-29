import { canonical } from "../actions/registry";
import { asksOwner, simulate, validate, type Definition, type WorkflowNode } from "./graph";
import { inputProblems, type InputField } from "./inputs";

/** Derived from the immutable definition, never from a model's assertions. */
export function skillContract(d: Definition) {
  const declared = d.inputs ?? [];
  const paths = new Set<string>();
  for (const n of d.nodes) {
    for (const m of JSON.stringify(n.config).matchAll(/\{\{\s*(input(?:\.[a-zA-Z0-9_]+)*)\s*\}\}/g))
      paths.add(m[1]!);
    if (["condition", "verify"].includes(n.type) && /^input(\.|$)/.test(String(n.config["left"])))
      paths.add(String(n.config["left"]));
  }
  return {
    format: "trinity.skill.contract/1" as const,
    inputs: declared.map((f) => ({ ...f, required: true })),
    inferredPaths: [...paths].filter((p) => !declared.some((f) => p === "input." + f.name)).sort(),
    outputs: d.nodes
      .filter((n) => !d.edges.some((e) => e.from === n.id))
      .map((n) => ({
        step: n.id,
        type: ["condition", "verify"].includes(n.type)
          ? "boolean"
          : [
                "format",
                "notify",
                "artifact",
                "ai",
                "ask",
                "remember",
                "recall",
                "wait",
                "code",
              ].includes(n.type)
            ? "text"
            : "unknown",
        conditional: d.edges.some((e) => e.to === n.id),
      })),
    maxTokens: d.maxTokens ?? null,
  };
}

const sampleValue = (f: InputField) =>
  f.type === "number" ? 1 : f.type === "boolean" ? true : "fixture";

/** Synthetic, deterministic data only. No model, network, credentials or real customer data. */
export function regressionSuite(d: Definition) {
  const input = Object.fromEntries((d.inputs ?? []).map((f) => [f.name, sampleValue(f)]));
  for (const p of skillContract(d).inferredPaths) {
    const key = p.split(".")[1];
    if (key && p.split(".").length === 2 && !Object.hasOwn(input, key)) input[key] = "fixture";
  }
  const baseline = simulate(d, input);
  const cases = [{ name: "valid_fixture", input, failures: [] as string[] }];
  for (const n of d.nodes.filter((n) =>
    ["action", "ai", "agent", "workflow", "each", "verify"].includes(n.type),
  ))
    if (baseline.trace.some((s) => s.id === n.id && s.status !== "skipped"))
      cases.push({ name: "failure:" + n.id, input, failures: [n.id] });
  return cases.map((test) => {
    const result = simulate(d, test.input, {}, test.failures);
    return {
      ...test,
      outcome: result.outcome,
      trace: result.trace.map(({ id, status }) => ({ id, status })),
    };
  });
}

export function regressionChanges(before: Definition, after: Definition): string[] {
  return regressionSuite(before)
    .filter((test) => {
      const actual = simulate(after, test.input, {}, test.failures);
      return (
        test.outcome !== actual.outcome ||
        canonical(test.trace) !== canonical(actual.trace.map(({ id, status }) => ({ id, status })))
      );
    })
    .map((test) => test.name);
}

export function assurance(d: Definition, examples: number) {
  const contract = skillContract(d);
  const tests = regressionSuite(d);
  const deficiencies = [
    ...(contract.inferredPaths.length ? ["undeclared_input_paths"] : []),
    ...(!examples ? ["no_owner_examples"] : []),
    ...(tests[0]?.outcome !== "completed" ? ["synthetic_fixture_failed"] : []),
    ...(d.nodes.some((n) => ["ai", "agent"].includes(n.type)) && d.maxTokens === undefined
      ? ["no_run_token_ceiling"]
      : []),
    ...(d.nodes.some((n) => ["ai", "agent", "action", "workflow", "each"].includes(n.type))
      ? ["external_behavior_unverified_by_simulation"]
      : []),
  ];
  return {
    contract,
    generated: tests.map(({ name, outcome, trace }) => ({ name, outcome, trace })),
    inputChecks: (d.inputs ?? []).map((f) => ({
      name: f.name,
      missingRejected: inputProblems(d.inputs, {}).includes(f.name),
    })),
    deficiencies,
    simulated: true,
  };
}

/** Model changes are intentionally narrow. The owner can author a new definition separately.
 * Preserve graph identity, all permission-bearing fields, dependencies, approvals and budget.
 * Even a wording change upstream of an effect may change its resolved arguments. */
export function improvementProblems(before: Definition, after: Definition): string[] {
  const errors = validate(after);
  if (errors.length) return errors;
  const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);
  const layout = (d: Definition) => d.nodes.map((n) => [n.id, n.type]);
  const edges = (d: Definition) => d.edges.map((e) => [e.from, e.to, e.when ?? "success"]).sort();
  if (
    !same(layout(before), layout(after)) ||
    !same(edges(before), edges(after)) ||
    !same(before.trigger, after.trigger) ||
    !same(before.inputs, after.inputs) ||
    !same(before.skills, after.skills) ||
    before.onFailure !== after.onFailure ||
    before.maxTokens !== after.maxTokens
  )
    return ["execution_boundary_changed"];
  const protectedIds = new Set<string>();
  const protect = (id: string) => {
    if (protectedIds.has(id)) return;
    protectedIds.add(id);
    for (const e of before.edges) if (e.to === id) protect(e.from);
  };
  for (const n of before.nodes)
    if (asksOwner(n) || !["ai", "format", "notify"].includes(n.type)) protect(n.id);
  // Unknown config fields must not be introduced into the small editable surface.
  const editable = (n: WorkflowNode) =>
    n.type === "ai" ? ["instructions", "data"] : n.type === "format" ? ["template"] : ["message"];
  for (const n of before.nodes) {
    const next = after.nodes.find((x) => x.id === n.id)!;
    if (protectedIds.has(n.id) && !same(n.config, next.config))
      return ["protected_step_changed:" + n.id];
    if (
      !protectedIds.has(n.id) &&
      Object.keys(next.config).some(
        (k) => !editable(n).includes(k) && !same(n.config[k], next.config[k]),
      )
    )
      return ["protected_config_changed:" + n.id];
  }
  return [];
}
