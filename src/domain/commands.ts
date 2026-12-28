import type { Feature } from "./entitlements";
import type { ActionKind } from "./types";

export type CommandCategory = "Plan" | "Create" | "Review" | "Control";

export interface SmartCommand {
  id: string;
  label: string;
  category: CommandCategory;
  /** Plain-language description of what happens, shown before anything runs. */
  preview: string;
  permissions: string[];
  /** How the approval rules classify it. */
  kind: ActionKind;
  /** "open" commands only take the customer to a screen; nothing is executed. */
  mode: "run" | "open";
  capability: string;
  feature?: Feature;
}

const INSIDE = "Create and change items inside Trinity";

/** The demonstration command set. Each one has a deterministic local handler in the service layer. */
export const COMMANDS: readonly SmartCommand[] = [
  {
    id: "organize_day",
    label: "Organize my day",
    category: "Plan",
    kind: "organize",
    mode: "run",
    capability: "Personal Chief of Staff",
    preview: "Puts your open tasks in this workspace in order of due date.",
    permissions: ["Read tasks in this workspace", INSIDE],
  },
  {
    id: "summarize_priorities",
    label: "Summarize my priorities",
    category: "Plan",
    kind: "draft",
    mode: "run",
    capability: "Personal Chief of Staff",
    preview: "Writes a note listing your three most urgent open tasks.",
    permissions: ["Read tasks in this workspace", INSIDE],
  },
  {
    id: "plan_business_week",
    label: "Help me plan my business week",
    category: "Plan",
    kind: "organize",
    mode: "run",
    capability: "Business Strategist",
    feature: "workspace.business",
    preview: "Adds three planning tasks for this week to your business workspace.",
    permissions: ["Read your business workspace", INSIDE],
  },
  {
    id: "new_goal",
    label: "Create a new personal goal",
    category: "Create",
    kind: "organize",
    mode: "run",
    capability: "Productivity Specialist",
    preview: "Adds a new goal to your personal workspace for you to rename.",
    permissions: [INSIDE],
  },
  {
    id: "create_reminder",
    label: "Create a reminder",
    category: "Create",
    kind: "reminder",
    mode: "run",
    capability: "Executive Assistant",
    preview: "Adds a reminder for tomorrow at 9:00 for you to rename.",
    permissions: [INSIDE],
  },
  {
    id: "prepare_followup",
    label: "Prepare a follow-up",
    category: "Create",
    kind: "draft",
    mode: "run",
    capability: "Executive Assistant",
    preview: "Saves a follow-up draft as a note. Nothing is sent to anyone.",
    permissions: [INSIDE],
  },
  {
    id: "add_task",
    label: "Add a task",
    category: "Create",
    kind: "organize",
    mode: "run",
    capability: "Productivity Specialist",
    preview: "Adds a new task to this workspace for you to rename.",
    permissions: [INSIDE],
  },
  {
    id: "create_automation",
    label: "Create an automation",
    category: "Create",
    kind: "organize",
    mode: "open",
    capability: "Automation Engineer",
    feature: "automation.builder",
    preview: "Opens the automation builder. Nothing is saved until you review it.",
    permissions: [],
  },
  {
    id: "show_approvals",
    label: "Show my pending approvals",
    category: "Review",
    kind: "organize",
    mode: "open",
    capability: "Security Guardian",
    preview: "Opens the actions waiting for your decision.",
    permissions: [],
  },
  {
    id: "show_learned",
    label: "Show what you learned about me",
    category: "Review",
    kind: "organize",
    mode: "open",
    capability: "Knowledge Specialist",
    preview: "Opens your Personal Brain.",
    permissions: [],
  },
  {
    id: "review_connections",
    label: "Review my connected applications",
    category: "Review",
    kind: "organize",
    mode: "open",
    capability: "Security Guardian",
    preview: "Opens your connections and their permissions.",
    permissions: [],
  },
  {
    id: "pause_automations",
    label: "Pause all automations",
    category: "Control",
    kind: "organize",
    mode: "run",
    capability: "Security Guardian",
    preview: "Turns on the emergency pause. Nothing runs until you resume.",
    permissions: ["Stop every routine and action"],
  },
];

export const COMMAND_CATEGORIES: readonly CommandCategory[] = [
  "Plan",
  "Create",
  "Review",
  "Control",
];

export function commandById(id: string): SmartCommand | undefined {
  return COMMANDS.find((c) => c.id === id);
}

/** Case-insensitive search over the translated label, preview and category. */
export function searchCommands(query: string, translate: (text: string) => string): SmartCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...COMMANDS];
  return COMMANDS.filter((c) =>
    [c.label, c.preview, c.category].some((text) => translate(text).toLowerCase().includes(q)),
  );
}
