import type { Category, Specialist } from "./agents";

export interface PlanTask {
  key: string;
  agentId: string;
  agentName: string;
  kind: "work" | "review";
  dependsOn: string[];
}

/** Specialists in the same phase run concurrently; later phases wait for earlier ones. */
const PHASE: Record<Category, number> = {
  research: 0,
  personal: 1,
  executive: 1,
  business: 1,
  technical: 1,
  data: 2,
  creative: 3,
  governance: 4,
};

export function buildPlan(
  agents: readonly Pick<Specialist, "id" | "name" | "category">[],
  reviewer: Pick<Specialist, "id" | "name"> | null,
): PlanTask[] {
  const ordered = [...agents].sort((a, b) => PHASE[a.category] - PHASE[b.category]);
  const tasks: PlanTask[] = ordered.map((a, i) => ({
    key: `t${i + 1}`,
    agentId: a.id,
    agentName: a.name,
    kind: "work",
    dependsOn: [],
  }));
  tasks.forEach((task, i) => {
    const phase = PHASE[ordered[i]!.category];
    task.dependsOn = tasks.filter((_, j) => PHASE[ordered[j]!.category] < phase).map((t) => t.key);
  });
  if (reviewer)
    tasks.push({
      key: "review",
      agentId: reviewer.id,
      agentName: reviewer.name,
      kind: "review",
      dependsOn: tasks.map((t) => t.key),
    });
  return tasks;
}

/** Kahn's algorithm, O(V+E). Rejects unknown, duplicate and cyclic dependencies. */
export function validPlan(tasks: readonly Pick<PlanTask, "key" | "dependsOn">[]): boolean {
  const keys = new Set(tasks.map((t) => t.key));
  if (!tasks.length || keys.size !== tasks.length) return false;
  if (tasks.some((t) => t.dependsOn.some((d) => !keys.has(d)))) return false;
  const done = new Set<string>();
  for (;;) {
    const ready = tasks.filter((t) => !done.has(t.key) && t.dependsOn.every((d) => done.has(d)));
    if (!ready.length) return done.size === tasks.length;
    ready.forEach((t) => done.add(t.key));
  }
}

/** Tasks that must be redone when `keys` are redone, including `keys`. */
export function withDependents(tasks: readonly PlanTask[], keys: readonly string[]): string[] {
  const affected = new Set(keys);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of tasks)
      if (!affected.has(t.key) && t.dependsOn.some((d) => affected.has(d))) {
        affected.add(t.key);
        grew = true;
      }
  }
  return [...affected];
}
