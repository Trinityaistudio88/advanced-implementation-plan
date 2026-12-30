export const WORKSPACE_VIEWS = [
  "overview",
  "assistant",
  "tasks",
  "apps",
  "automations",
  "library",
  "control",
] as const;
export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number];

export function workspaceView(value: unknown): WorkspaceView | undefined {
  return WORKSPACE_VIEWS.find((view) => view === value);
}

export function accessEmail(value: string): string | null {
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
