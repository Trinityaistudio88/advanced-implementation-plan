import { hasFeature, type Feature } from "./entitlements";
import type { InsightCategory, Tier } from "./types";

/**
 * The one personalization model. Screens never branch on objectives themselves:
 * they ask `personalize()` what to show.
 */
export interface Objective {
  id: string;
  label: string;
  commands: string[];
  integrations: string[];
  templates: string[];
  insights: InsightCategory[];
  specialists: string[];
  /** The lowest tier that serves this objective well. */
  tier: Tier;
  business?: true;
}

export const OBJECTIVES: readonly Objective[] = [
  {
    id: "personal_life",
    label: "Manage my personal life",
    commands: ["organize_day", "create_reminder"],
    integrations: ["gcal"],
    templates: ["qs_morning", "qs_evening"],
    insights: ["responsibility", "deadline"],
    specialists: ["chief"],
    tier: "essential",
  },
  {
    id: "business",
    label: "Manage my business",
    commands: ["plan_business_week", "prepare_followup"],
    integrations: ["gmail", "gdrive"],
    templates: ["qs_followup", "qs_meeting"],
    insights: ["opportunity", "communication"],
    specialists: ["strategist"],
    tier: "pro",
    business: true,
  },
  {
    id: "organized",
    label: "Become more organized",
    commands: ["organize_day", "add_task"],
    integrations: ["gcal"],
    templates: ["qs_weekly", "qs_personal"],
    insights: ["unfinished", "deadline"],
    specialists: ["productivity"],
    tier: "essential",
  },
  {
    id: "career",
    label: "Grow my career",
    commands: ["new_goal", "summarize_priorities"],
    integrations: ["gcal"],
    templates: ["qs_goals", "qs_learning"],
    insights: ["goal", "learning"],
    specialists: ["coach"],
    tier: "pro",
  },
  {
    id: "productivity",
    label: "Improve my productivity",
    commands: ["summarize_priorities", "organize_day"],
    integrations: ["gcal", "gmail"],
    templates: ["qs_morning", "qs_projects"],
    insights: ["optimization", "unfinished"],
    specialists: ["productivity"],
    tier: "essential",
  },
  {
    id: "learning",
    label: "Learn new skills",
    commands: ["new_goal", "create_reminder"],
    integrations: [],
    templates: ["qs_learning"],
    insights: ["learning", "goal"],
    specialists: ["coach"],
    tier: "pro",
  },
  {
    id: "projects",
    label: "Manage multiple projects",
    commands: ["summarize_priorities", "add_task"],
    integrations: ["gdrive"],
    templates: ["qs_projects", "qs_weekly"],
    insights: ["deadline", "conflict"],
    specialists: ["chief"],
    tier: "pro",
  },
  {
    id: "routine",
    label: "Create an intelligent daily routine",
    commands: ["create_automation", "organize_day"],
    integrations: ["gcal"],
    templates: ["qs_morning", "qs_evening", "qs_accountability"],
    insights: ["routine"],
    specialists: ["productivity"],
    tier: "essential",
  },
  {
    id: "automate",
    label: "Automate repetitive responsibilities",
    commands: ["create_automation", "show_approvals"],
    integrations: ["gmail", "gcal"],
    templates: ["qs_email", "qs_followup"],
    insights: ["routine", "optimization"],
    specialists: ["automation"],
    tier: "pro",
  },
  {
    id: "build_business",
    label: "Build and manage a business",
    commands: ["plan_business_week", "new_goal"],
    integrations: ["gmail", "gdrive"],
    templates: ["qs_content", "qs_followup"],
    insights: ["opportunity", "goal"],
    specialists: ["strategist", "supervisor"],
    tier: "pro",
    business: true,
  },
  {
    id: "communication",
    label: "Organize communication",
    commands: ["prepare_followup", "review_connections"],
    integrations: ["gmail", "telegram"],
    templates: ["qs_email", "qs_meeting"],
    insights: ["communication"],
    specialists: ["exec"],
    tier: "essential",
  },
  {
    id: "accountability",
    label: "Improve personal accountability",
    commands: ["new_goal", "show_learned"],
    integrations: [],
    templates: ["qs_accountability", "qs_goals"],
    insights: ["goal", "unfinished"],
    specialists: ["coach"],
    tier: "essential",
  },
];

const DEFAULT_COMMANDS = [
  "organize_day",
  "new_goal",
  "summarize_priorities",
  "create_reminder",
  "show_learned",
];

export interface Personalization {
  /** Smart command ids for the home screen and first actions, most relevant first. */
  commands: string[];
  integrations: string[];
  templates: string[];
  insightCategories: InsightCategory[];
  specialists: string[];
  wantsBusiness: boolean;
  recommendedTier: Tier;
  /** The objective labels that led to the recommendation. */
  reasons: string[];
}

/** Ranks by how many chosen objectives ask for each entry, keeping first-seen order for ties. */
function rank<T>(lists: T[][]): T[] {
  const score = new Map<T, number>();
  for (const list of lists) for (const x of list) score.set(x, (score.get(x) ?? 0) + 1);
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([x]) => x);
}

const RANK: Record<Tier, number> = { essential: 0, pro: 1, omni: 2 };

export function recommendTier(objectiveIds: readonly string[]): { tier: Tier; reasons: string[] } {
  const chosen = OBJECTIVES.filter((o) => objectiveIds.includes(o.id));
  const business = chosen.filter((o) => o.business);
  // Omni is suggested only for a customer who both runs and builds businesses across several projects.
  if (business.length >= 2 && objectiveIds.includes("projects"))
    return { tier: "omni", reasons: [...business.map((o) => o.label), "Manage multiple projects"] };
  const pro = chosen.filter((o) => RANK[o.tier] >= RANK.pro);
  if (pro.length > 0) return { tier: "pro", reasons: pro.map((o) => o.label) };
  return { tier: "essential", reasons: chosen.map((o) => o.label) };
}

export function personalize(
  objectiveIds: readonly string[],
  tier: Tier,
  commandFeature: (id: string) => Feature | undefined = () => undefined,
): Personalization {
  const chosen = OBJECTIVES.filter((o) => objectiveIds.includes(o.id));
  const recommendation = recommendTier(objectiveIds);
  const commands = chosen.length ? rank(chosen.map((o) => o.commands)) : DEFAULT_COMMANDS;
  for (const d of DEFAULT_COMMANDS)
    if (commands.length < 5 && !commands.includes(d)) commands.push(d);
  return {
    // A command the current plan cannot run is never the first thing a customer sees.
    commands: commands.filter((id) => {
      const feature = commandFeature(id);
      return !feature || hasFeature(tier, feature);
    }),
    integrations: rank(chosen.map((o) => o.integrations)),
    templates: rank(chosen.map((o) => o.templates)),
    insightCategories: rank(chosen.map((o) => o.insights)),
    specialists: rank(chosen.map((o) => o.specialists)),
    wantsBusiness: chosen.some((o) => o.business),
    recommendedTier: recommendation.tier,
    reasons: recommendation.reasons,
  };
}
