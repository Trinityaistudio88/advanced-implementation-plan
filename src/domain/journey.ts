import { hasFeature } from "./entitlements";
import type {
  AppPath,
  AssistantProfile,
  Automation,
  Business,
  CustomerPreferences,
  IntegrationConnection,
  MemoryRecord,
  ProviderConnection,
  Tier,
  WorkspaceItem,
} from "./types";

/**
 * The learning journey and the activation checklist.
 * Everything here is computed from what the customer has actually set up.
 * There are no scores and no percentages of "intelligence".
 */
export interface JourneyInput {
  customerName: string;
  assistant: AssistantProfile;
  preferences: CustomerPreferences;
  tier: Tier;
  providers: readonly ProviderConnection[];
  integrations: readonly IntegrationConnection[];
  automations: readonly Automation[];
  items: readonly WorkspaceItem[];
  memories: readonly MemoryRecord[];
  businesses: readonly Business[];
  learningPaused: boolean;
  decidedApprovals: number;
  completedActions: number;
}

export interface JourneyStep {
  id: string;
  label: string;
  done: boolean;
  to: AppPath | "calibration";
  /** Required steps make the assistant usable; the rest are optional improvements. */
  required: boolean;
}

export interface Milestone {
  id: string;
  title: string;
  description: string;
  steps: JourneyStep[];
  status: "done" | "in_progress" | "not_started";
}

export function milestones(s: JourneyInput): Milestone[] {
  const calibrated = s.assistant.calibration.status === "done";
  const personalItems = s.items.filter((i) => i.scope === "personal");
  const businessItems = s.items.filter((i) => i.scope !== "personal");
  const open = (category: string) =>
    s.items.some((i) => i.category === category && i.status === "open");
  const business = hasFeature(s.tier, "workspace.business");
  const proactive = hasFeature(s.tier, "insights.proactive");

  const groups: Omit<Milestone, "status">[] = [
    {
      id: "knowing",
      title: "Getting to know you",
      description: "Your identity and basic preferences are set.",
      steps: [
        {
          id: "name",
          label: "Tell Trinity your name",
          done: s.customerName.trim().length > 0,
          to: "/settings",
          required: true,
        },
        {
          id: "objectives",
          label: "Choose what you want help with",
          done: s.preferences.objectives.length > 0,
          to: "/journey",
          required: true,
        },
        {
          id: "calibrate",
          label: "Answer the quick-start questions",
          done: calibrated,
          to: "calibration",
          required: false,
        },
      ],
    },
    {
      id: "routines",
      title: "Understanding your routines",
      description: "Trinity knows when you work and which routines you approved.",
      steps: [
        {
          id: "hours",
          label: "Set your working hours and briefing time",
          done: calibrated,
          to: "calibration",
          required: false,
        },
        {
          id: "routine",
          label: "Turn on your first routine",
          done: s.automations.some((a) => a.enabled),
          to: "/actions",
          required: false,
        },
        {
          id: "quiet",
          label: "Configure quiet hours",
          done: s.preferences.notifications.quietHours.enabled,
          to: "/notifications",
          required: false,
        },
      ],
    },
    {
      id: "priorities",
      title: "Understanding your priorities",
      description: "Your goals, projects and responsibilities are organized.",
      steps: [
        {
          id: "goal",
          label: "Set your first goal",
          done: open("goals"),
          to: "/workspace/personal",
          required: true,
        },
        {
          id: "task",
          label: "Add a task",
          done: open("tasks"),
          to: "/workspace/personal",
          required: false,
        },
        {
          id: "project",
          label: "Add a project",
          done: open("projects"),
          to: "/workspace/personal",
          required: false,
        },
      ],
    },
    {
      id: "tools",
      title: "Working with your tools",
      description: "The connections you authorized are available.",
      steps: [
        {
          id: "provider",
          label: "Connect intelligence",
          done: s.providers.some((p) => p.state === "connected"),
          to: "/connections",
          required: true,
        },
        {
          id: "calendar",
          label: "Connect your calendar",
          done: s.integrations.some(
            (i) => (i.id === "gcal" || i.id === "mscal") && i.state === "connected",
          ),
          to: "/connections",
          required: false,
        },
      ],
    },
    {
      id: "proactive",
      title: "Supporting proactively",
      description: "Routines and proactive help are switched on.",
      steps: [
        {
          id: "suggestions",
          label: "Turn on proactive suggestions",
          done: proactive && s.preferences.notifications.channels.insights,
          to: proactive ? "/notifications" : "/plans",
          required: false,
        },
        {
          id: "learning",
          label: "Keep learning switched on",
          done: !s.learningPaused,
          to: "/brain",
          required: false,
        },
        {
          id: "memory",
          label: "Confirm something Trinity learned",
          done: s.memories.some((m) => m.provenance === "confirmed_fact"),
          to: "/brain",
          required: false,
        },
      ],
    },
    {
      id: "coordinating",
      title: "Coordinating your life",
      description: "Personal and professional work run inside the permissions you approved.",
      steps: [
        {
          id: "privacy",
          label: "Review an approval",
          done: s.decidedApprovals > 0,
          to: "/actions",
          required: true,
        },
        {
          id: "first_action",
          label: "Complete your first task with Trinity",
          done: s.completedActions > 0,
          to: "/commands",
          required: true,
        },
        {
          id: "business",
          label: "Add your current business",
          done:
            business &&
            s.businesses.length > 0 &&
            businessItems.length > 0 &&
            personalItems.length > 0,
          to: business ? "/workspace/business" : "/plans",
          required: false,
        },
      ],
    },
  ];

  return groups.map((g) => {
    const done = g.steps.filter((x) => x.done).length;
    return {
      ...g,
      status: done === g.steps.length ? "done" : done > 0 ? "in_progress" : "not_started",
    };
  });
}

/** The next useful setup steps, never a purchase. Dismissed ones stay hidden. */
export function nextSuggestions(
  input: JourneyInput,
  dismissed: readonly string[],
  limit = 3,
): JourneyStep[] {
  const steps = milestones(input).flatMap((m) => m.steps);
  const seen = new Set<string>();
  return [...steps.filter((x) => x.required), ...steps.filter((x) => !x.required)]
    .filter((x) => !x.done && !dismissed.includes(x.id) && x.to !== "/plans")
    .filter((x) => (seen.has(x.label) ? false : (seen.add(x.label), true)))
    .slice(0, limit);
}

export function activationChecklist(input: JourneyInput): {
  required: JourneyStep[];
  optional: JourneyStep[];
} {
  const steps = milestones(input).flatMap((m) => m.steps);
  return { required: steps.filter((x) => x.required), optional: steps.filter((x) => !x.required) };
}
