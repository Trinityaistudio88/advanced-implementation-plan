import {
  LIMITS,
  order,
  type Branch,
  type Definition,
  type NodeType,
  type WorkflowNode,
} from "./graph";

export const NODE_LABELS: Record<NodeType, string> = {
  code: "Run code",
  ai: "AI step",
  agent: "Specialist mission",
  action: "Web or app action",
  condition: "Condition",
  approval: "Ask for approval",
  notify: "Notify me",
  wait: "Wait",
  recall: "Recall from memory",
  workflow: "Run another automation",
  each: "Repeat for each item",
  ask: "Ask me a question",
  remember: "Remember this",
  verify: "Check the result",
  format: "Format text",
  artifact: "Save a document",
};

const DEFAULTS: Record<NodeType, Record<string, unknown>> = {
  code: { code: "return input.trim();", input: "" },
  ai: { instructions: "" },
  agent: { objective: "" },
  action: { tool: "browser.read", input: { url: "" } },
  condition: { left: "input.value", op: "eq", right: "" },
  approval: { message: "" },
  notify: { message: "" },
  wait: { minutes: 60 },
  recall: { query: "" },
  workflow: { workflowId: "", input: "" },
  each: { workflowId: "", items: "" },
  ask: { message: "" },
  remember: { content: "" },
  verify: { left: "input.value", op: "exists", right: "" },
  format: { template: "" },
  artifact: { name: "Report", content: "" },
};

export const emptyDefinition = (): Definition => ({
  schema: 1,
  trigger: { type: "manual" },
  nodes: [],
  edges: [],
});

/** Every edit returns a new definition, which is what makes undo a simple history list. */
export function addNode(d: Definition, type: NodeType, label: string): Definition {
  if (d.nodes.length >= LIMITS.nodes) return d;
  let n = 1;
  while (d.nodes.some((x) => x.id === `${type}_${n}`)) n++;
  const node: WorkflowNode = {
    id: `${type}_${n}`,
    type,
    label,
    config: structuredClone(DEFAULTS[type]),
  };
  return { ...d, nodes: [...d.nodes, node] };
}

export const updateNode = (
  d: Definition,
  id: string,
  patch: Partial<WorkflowNode>,
): Definition => ({
  ...d,
  nodes: d.nodes.map((n) => (n.id === id ? { ...n, ...patch, id: n.id } : n)),
});

export const removeNode = (d: Definition, id: string): Definition => ({
  ...d,
  nodes: d.nodes.filter((n) => n.id !== id),
  edges: d.edges.filter((e) => e.from !== id && e.to !== id),
});

/** Refuses connections that would loop, so the canvas can never hold an unrunnable graph. */
export function connect(d: Definition, from: string, to: string, when?: Branch): Definition {
  const source = d.nodes.find((n) => n.id === from);
  if (!source || from === to || !d.nodes.some((n) => n.id === to)) return d;
  const branch = when ?? (source.type === "condition" ? "true" : "success");
  const edges = [
    ...d.edges.filter((e) => !(e.from === from && e.to === to)),
    { from, to, ...(branch === "success" ? {} : { when: branch }) },
  ];
  return order(d.nodes, edges) ? { ...d, edges } : d;
}

export const disconnect = (d: Definition, from: string, to: string): Definition => ({
  ...d,
  edges: d.edges.filter((e) => !(e.from === from && e.to === to)),
});

/** Reuses a saved workflow as building blocks: its steps are copied in under fresh ids and
 * every internal reference is rewritten, so the copy can be edited and versioned on its own. */
export function insert(d: Definition, block: Definition, after?: string): Definition {
  if (d.nodes.length + block.nodes.length > LIMITS.nodes || block.onFailure) return d;
  const inputs = [...(d.inputs ?? [])];
  for (const f of block.inputs ?? []) {
    const existing = inputs.find((x) => x.name === f.name);
    if (existing && existing.type !== f.type) return d;
    if (!existing) inputs.push(f);
  }
  if (inputs.length > 12) return d;
  const skills = [...(d.skills ?? [])];
  for (const ref of block.skills ?? []) {
    const previous = skills.find((x) => x.id === ref.id);
    if (previous && previous.version !== ref.version) return d;
    if (!previous) skills.push(ref);
  }
  if (after && !d.nodes.some((n) => n.id === after)) return d;
  const roots = block.nodes.filter((x) => !block.edges.some((e) => e.to === x.id));
  if (d.edges.length + block.edges.length + (after ? roots.length : 0) > LIMITS.edges) return d;
  const taken = new Set(d.nodes.map((n) => n.id));
  const names = new Map<string, string>();
  for (const n of block.nodes) {
    let id = n.id;
    for (let i = 2; taken.has(id); i++) id = `${n.id.slice(0, 28)}_${i}`;
    taken.add(id);
    names.set(n.id, id);
  }
  const rewrite = (text: string) =>
    text.replace(/\bsteps\.([a-z][a-z0-9_]*)/g, (all, id: string) =>
      names.has(id) ? `steps.${names.get(id)}` : all,
    );
  const nodes = block.nodes.map(({ position: _position, ...n }) => ({
    ...n,
    id: names.get(n.id)!,
    config: JSON.parse(rewrite(JSON.stringify(n.config))) as Record<string, unknown>,
  }));
  const edges = block.edges.map((e) => ({ ...e, from: names.get(e.from)!, to: names.get(e.to)! }));
  let result = {
    ...d,
    nodes: [...d.nodes, ...nodes],
    edges: [...d.edges, ...edges],
    ...(inputs.length ? { inputs } : {}),
    ...(skills.length ? { skills } : {}),
  };
  // A reusable block cannot silently discard its original run token ceiling.
  if (block.maxTokens !== undefined)
    result = { ...result, maxTokens: Math.min(d.maxTokens ?? block.maxTokens, block.maxTokens) };
  if (after) for (const n of roots) result = connect(result, after, names.get(n.id)!);
  return result;
}

/** What publishing would change, in step ids, for review before activation. */
export function diff(before: Definition, after: Definition) {
  const old = new Map(before.nodes.map((n) => [n.id, n]));
  const same = (a: WorkflowNode, b: WorkflowNode) =>
    JSON.stringify([a.type, a.label, a.config]) === JSON.stringify([b.type, b.label, b.config]);
  const links = (d: Definition) => d.edges.map((e) => `${e.from}>${e.to}:${e.when ?? "success"}`);
  const [was, is] = [links(before), links(after)];
  return {
    added: after.nodes.filter((n) => !old.has(n.id)).map((n) => n.id),
    removed: before.nodes.filter((n) => !after.nodes.some((x) => x.id === n.id)).map((n) => n.id),
    changed: after.nodes.filter((n) => old.has(n.id) && !same(old.get(n.id)!, n)).map((n) => n.id),
    rewired: was.length !== is.length || is.some((l) => !was.includes(l)),
    trigger: JSON.stringify(before.trigger) !== JSON.stringify(after.trigger),
  };
}

/** Places nodes without a saved position in columns by their distance from the start. */
export function layout(d: Definition): Record<string, { x: number; y: number }> {
  const depth = new Map<string, number>();
  for (const id of order(d.nodes, d.edges) ?? d.nodes.map((n) => n.id))
    depth.set(
      id,
      Math.max(0, ...d.edges.filter((e) => e.to === id).map((e) => (depth.get(e.from) ?? 0) + 1)),
    );
  const rows = new Map<number, number>();
  return Object.fromEntries(
    d.nodes.map((n) => {
      const column = depth.get(n.id) ?? 0;
      const row = rows.get(column) ?? 0;
      rows.set(column, row + 1);
      return [n.id, n.position ?? { x: column * 240, y: row * 110 }];
    }),
  );
}
