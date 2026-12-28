import type { CustomerPreferences, InsightCategory, ProactiveInsight } from "./types";

export const INSIGHT_CATEGORY_LABEL: Record<InsightCategory, string> = {
  responsibility: "Upcoming responsibility",
  communication: "Important communication",
  deadline: "Deadline risk",
  conflict: "Schedule conflict",
  opportunity: "Business opportunity",
  goal: "Goal progress",
  routine: "Routine suggestion",
  optimization: "Optimization suggestion",
  unfinished: "Unfinished task",
  integration: "Integration issue",
  learning: "Learning suggestion",
  security: "Security concern",
};

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** True when `minuteOfDay` falls inside the window; windows may cross midnight. */
export function inWindow(start: string, end: string, minuteOfDay: number): boolean {
  const a = minutes(start);
  const z = minutes(end);
  if (a === z) return false;
  return a < z ? minuteOfDay >= a && minuteOfDay < z : minuteOfDay >= a || minuteOfDay < z;
}

export function isQuietNow(
  quiet: CustomerPreferences["notifications"]["quietHours"],
  minuteOfDay: number,
): boolean {
  return quiet.enabled && inWindow(quiet.start, quiet.end, minuteOfDay);
}

/** How many new suggestions each frequency setting shows at once. */
export const FREQUENCY_LIMIT: Record<CustomerPreferences["notifications"]["frequency"], number> = {
  minimal: 1,
  balanced: 3,
  frequent: Number.POSITIVE_INFINITY,
};

export type Delivery = "show" | "held_quiet" | "held_limit" | "snoozed" | "off";

const URGENCY_RANK = { high: 0, normal: 1, low: 2 } as const;

/**
 * Decides what the customer sees now. Their settings always win:
 * suggestions turned off show nothing, quiet hours hold everything, and the
 * frequency setting caps how many appear, most urgent first.
 */
export function deliverInsights(
  insights: readonly ProactiveInsight[],
  notifications: CustomerPreferences["notifications"],
  now: Date,
): { insight: ProactiveInsight; delivery: Delivery }[] {
  const open = insights
    .filter((i) => i.status === "new" || i.status === "postponed")
    .sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency]);
  const quiet = isQuietNow(notifications.quietHours, now.getHours() * 60 + now.getMinutes());
  let shown = 0;
  return open.map((insight) => {
    if (!notifications.channels.insights) return { insight, delivery: "off" as const };
    if (insight.snoozedUntil && new Date(insight.snoozedUntil).getTime() > now.getTime())
      return { insight, delivery: "snoozed" as const };
    if (quiet) return { insight, delivery: "held_quiet" as const };
    if (shown >= FREQUENCY_LIMIT[notifications.frequency])
      return { insight, delivery: "held_limit" as const };
    shown += 1;
    return { insight, delivery: "show" as const };
  });
}
