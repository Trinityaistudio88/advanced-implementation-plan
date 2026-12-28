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
  const actions = new Set(
    current.nodes.filter((n) => n.type === "action").map((n) => canonical(n.config)),
  );
  if (proposed.nodes.some((n) => n.type === "action" && !actions.has(canonical(n.config))))
    problems.push("action_changed");
  const references = (d: Definition) => [
    ...d.nodes.map((n: WorkflowNode) => n.config["workflowId"]).filter(Boolean),
    ...(d.onFailure ? [d.onFailure] : []),
  ];
  const known = new Set(references(current));
  if (references(proposed).some((id) => !known.has(id))) problems.push("automation_changed");
  if (
    current.nodes.some(
      (n) =>
        n.type === "approval" &&
        !proposed.nodes.some((p) => p.id === n.id && p.type === "approval"),
    )
  )
    problems.push("approval_removed");
  return problems;
}
