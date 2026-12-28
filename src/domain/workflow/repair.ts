import type { Definition, WorkflowNode } from "./graph";

/** What a suggested fix may not change. A model reading a failed run has read untrusted data, so
 * it may reword and re-order steps but never widen what the workflow reaches or skip a check. */
export function unsafeRepair(current: Definition, proposed: Definition): string[] {
  const problems: string[] = [];
  const canonical = (v: unknown): string =>
    JSON.stringify(v, (_k, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
        : value,
    ) ?? "";
  if (canonical(current.trigger) !== canonical(proposed.trigger)) problems.push("trigger_changed");
  const remaining = current.nodes
    .filter((n) => n.type === "action")
    .map((n) => canonical(n.config));
  // Each existing action may appear once at most: a repair cannot add or repeat an effect.
  for (const node of proposed.nodes.filter((n) => n.type === "action")) {
    const at = remaining.indexOf(canonical(node.config));
    if (at < 0) {
      problems.push("action_changed");
      break;
    }
    remaining.splice(at, 1);
  }
  const references = (d: Definition) => [
    ...d.nodes.map((n: WorkflowNode) => n.config["workflowId"]).filter(Boolean),
    ...(d.onFailure ? [d.onFailure] : []),
  ];
  const known = new Set(references(current));
  if (references(proposed).some((id) => !known.has(id))) problems.push("automation_changed");
  // With an owner decision or a check in the flow, rewiring could route around it, so the shape
  // is frozen. A repair also cannot add a step that writes to memory.
  const guarded = (n: WorkflowNode) => ["approval", "ask", "remember", "verify"].includes(n.type);
  if ([...current.nodes, ...proposed.nodes].some(guarded)) {
    const shape = (d: Definition) =>
      canonical([
        d.nodes.map((n) => [n.id, n.type, guarded(n) ? n.config : null]).sort(),
        d.edges.map((e) => [e.from, e.to, e.when]).sort(),
      ]);
    if (shape(current) !== shape(proposed)) problems.push("approval_path_changed");
  }
  return problems;
}
