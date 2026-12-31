import type { SQL } from "bun";
import {
  rankFocus,
  type FocusTask,
  type FocusApproval,
} from "../../src/domain/personal-intelligence";

/** Called under workspace lock + RLS. All fields are sourced from the personal scope. */
export async function personalBrief(tx: SQL, at = new Date()) {
  const now = at.toISOString(),
    horizon = new Date(at.getTime() + 7 * 86400000).toISOString(),
    today = new Date(at.getTime() + 86400000).toISOString();
  const [counts] = await tx`SELECT count(*) FILTER(WHERE due_at<=${now})::int AS overdue,
    count(*) FILTER(WHERE due_at>${now} AND due_at<=${today})::int AS due_today,
    count(*) FILTER(WHERE due_at>${today} AND due_at<=${horizon})::int AS due_week,
    count(*) FILTER(WHERE due_at IS NULL)::int AS unscheduled
    FROM operation_items WHERE scope='personal' AND completed_at IS NULL`;
  const [pending] =
    await tx`SELECT count(*)::int AS approvals FROM operation_plans WHERE scope='personal' AND status='pending'`;
  const tasks =
    (await tx`SELECT id,title,due_at,created_at FROM operation_items WHERE scope='personal' AND completed_at IS NULL AND(due_at<=${horizon} OR due_at IS NULL) ORDER BY due_at NULLS LAST,created_at,id LIMIT 30`) as FocusTask[];
  const approvals =
    (await tx`SELECT id,title,created_at FROM operation_plans WHERE scope='personal' AND status='pending' ORDER BY created_at,id LIMIT 10`) as FocusApproval[];
  const due = tasks
    .filter((t) => t.due_at !== null && new Date(t.due_at).getTime() <= Date.parse(today))
    .slice(0, 10)
    .map((t) => ({
      id: t.id,
      title: t.title,
      due_at: t.due_at,
      overdue: new Date(t.due_at!).getTime() <= at.getTime(),
    }));
  return {
    generatedAt: now,
    counts: {
      overdue: counts.overdue,
      dueToday: counts.due_today,
      dueWeek: counts.due_week,
      unscheduled: counts.unscheduled,
      approvals: pending.approvals,
    },
    due,
    approvals,
    focus: rankFocus(tasks, approvals, at),
  };
}

export function briefNotification(brief: Awaited<ReturnType<typeof personalBrief>>) {
  const reasons = {
    overdue: "Overdue",
    due_today: "Due within 24 hours",
    approval: "Pending approval",
    due_week: "Due within 7 days",
    unscheduled: "No deadline",
  };
  const c = brief.counts;
  return [
    `Overdue: ${c.overdue} · Next 24h: ${c.dueToday} · Next 7 days: ${c.dueWeek} · Pending approvals: ${c.approvals} · Unscheduled: ${c.unscheduled}`,
    ...brief.focus.map((item) => `${reasons[item.reason]}: ${item.title}`),
  ].join("\n");
}
