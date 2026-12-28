import {
  LIMITS,
  order,
  type Branch,
  type Definition,
  type NodeType,
  type WorkflowNode,
} from "./graph";

export const NODE_LABELS: Record<NodeType, string> = {
  ai: "AI step",
  agent: "Specialist mission",
  action: "Web or app action",
  condition: "Condition",
  approval: "Ask for approval",
  notify: "Notify me",
  wait: "Wait",
};

const DEFAULTS: Record<NodeType, Record<string, unknown>> = {
  ai: { instructions: "" },
  agent: { objective: "" },
  action: { tool: "browser.read", input: { url: "" } },
  condition: { left: "input.value", op: "eq", right: "" },
  approval: { message: "" },
  notify: { message: "" },
  wait: { minutes: 60 },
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
