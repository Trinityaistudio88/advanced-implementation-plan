/** The few things that make Trinity useful. Pure, so the page and the reminder always agree. */
export interface SetupInput {
  name: string;
  areas: number;
  /** null: this screen cannot know, so the step is offered but not counted. */
  ai: boolean | null;
  apps: boolean | null;
  installed: boolean;
}
export type SetupStepId = "name" | "life" | "ai" | "apps" | "phone";

export function setupSteps(input: SetupInput): { id: SetupStepId; done: boolean | null }[] {
  return [
    { id: "name", done: input.name.trim().length > 0 },
    { id: "life", done: input.areas > 0 },
    { id: "ai", done: input.ai },
    { id: "apps", done: input.apps },
    { id: "phone", done: input.installed },
  ];
}

export function setupProgress(input: SetupInput): { done: number; total: number } {
  const known = setupSteps(input).filter((s) => s.done !== null);
  return { done: known.filter((s) => s.done).length, total: known.length };
}
