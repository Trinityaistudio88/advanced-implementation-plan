import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Checkbox } from "@/components/ui/checkbox";
import { DemoTag, PageHeader, ProgressBar, Section, StateView, Surface } from "@/design-system/ui";
import { activeScope, inScope } from "@/domain/context";
import { deliverInsights, FREQUENCY_LIMIT } from "@/domain/insights";
import type { WorkspaceItem } from "@/domain/types";
import { formatDate, useI18n } from "@/i18n";
import { Gate, useEntitlement } from "@/licensing/Gate";
import { InsightCard } from "@/notifications/InsightCard";
import { NotificationPreferences } from "@/notifications/NotificationPreferences";
import { services } from "@/services";
import { LiveOperationsBoard } from "@/workspaces/LiveOperationsBoard";
import { useApp, useLive } from "@/store/store";
import artwork from "@/assets/art/today.webp.asset.json";

export const Route = createFileRoute("/today")({
  head: () => ({
    meta: [
      { title: "Today — TRINITY ONE" },
      {
        name: "description",
        content:
          "Your daily briefing: meetings, priorities, deadlines, routines and proactive suggestions in one calm view.",
      },
      { property: "og:title", content: "Today — TRINITY ONE" },
      {
        property: "og:description",
        content: "Your daily briefing, priorities and proactive suggestions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Today,
});

function Rows({
  items,
  checkable,
  empty,
}: {
  items: WorkspaceItem[];
  checkable?: boolean;
  empty: string;
}) {
  const { tx, lang } = useI18n();
  if (items.length === 0) return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="grid">
      {items.map((item) => (
        <li
          key={item.id}
          className="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline py-2 last:border-b-0"
        >
          {checkable ? (
            <Checkbox
              aria-label={tx(item.title)}
              checked={item.status === "done"}
              onCheckedChange={(v) =>
                services.workspace.updateItem(item.id, { status: v ? "done" : "open" })
              }
            />
          ) : (
            <span
              aria-hidden
              className="size-1.5 rounded-full bg-primary shadow-[0_0_8px_var(--primary)]"
            />
          )}
          <div className="min-w-0">
            <p
              className={
                item.status === "done"
                  ? "truncate text-sm text-muted-foreground line-through"
                  : "truncate text-sm"
              }
            >
              {tx(item.title)}
            </p>
            {item.progress !== undefined ? (
              <div className="mt-1.5 max-w-40">
                <ProgressBar value={item.progress} label={tx(item.title)} />
              </div>
            ) : null}
          </div>
          <span className="text-xs text-muted-foreground">
            {item.value ??
              (item.date
                ? formatDate(item.date, lang, {
                    weekday: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })
                : "")}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Today() {
  const live = useLive();
  return live ? <LiveToday /> : <DemoToday />;
}

function LiveToday() {
  const { t } = useI18n();
  const business = useApp((s) => s.context.mode === "business");
  const scope = business ? "business" : "personal";
  return (
    <>
      <PageHeader
        art={artwork.url}
        title={t("Today")}
        eyebrow={business ? t("Business briefing") : t("Morning briefing")}
        description={t("Your real workspace priorities and deadlines, without sample data.")}
      />
      <LiveOperationsBoard key={scope} scope={scope} />
    </>
  );
}

function DemoToday() {
  const { t, tx, lang } = useI18n();
  const proactive = useEntitlement("insights.proactive");
  const context = useApp((s) => s.context);
  const customer = useApp((s) => s.customer.name.trim());
  const allItems = useApp((s) => s.items);
  const allInsights = useApp((s) => s.insights);
  const allExecutions = useApp((s) => s.executions);
  const allAutomations = useApp((s) => s.automations);
  const allApprovals = useApp((s) => s.approvals);
  const notifications = useApp((s) => s.preferences.notifications);
  const calibration = useApp((s) => s.assistant.calibration);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);

  const scope = activeScope(context);
  const business = context.mode === "business";
  const items = inScope(allItems, scope).filter((i) => i.status !== "archived");
  const open = items.filter((i) => i.status === "open");
  const byDate = (a: WorkspaceItem, c: WorkspaceItem) =>
    (a.date ?? "9").localeCompare(c.date ?? "9");
  const week = (now ?? 0) + 7 * 24 * 3600000;
  const meetings = open
    .filter((i) => (i.category === "calendar" || i.category === "meetings") && i.date)
    .sort(byDate)
    .slice(0, 4);
  const tasks = items.filter((i) => i.category === "tasks").sort(byDate);
  const priorities = tasks.filter((i) => i.status === "open").slice(0, 3);
  const deadlines = open
    .filter(
      (i) =>
        i.date &&
        now !== null &&
        new Date(i.date).getTime() < week &&
        i.category !== "calendar" &&
        i.category !== "meetings",
    )
    .sort(byDate)
    .slice(0, 4);
  const goals = open.filter((i) => i.category === "goals");
  const routines = business ? [] : open.filter((i) => i.category === "habits");
  const activeAutomations = inScope(allAutomations, scope).filter((a) => a.enabled);
  const projects = open.filter((i) => i.category === "projects");
  const opportunities = open.filter((i) => i.category === "opportunities");
  // The customer's quiet hours, limits and switches decide what is shown, most urgent first.
  const delivered =
    now === null ? [] : deliverInsights(inScope(allInsights, scope), notifications, new Date(now));
  const insights = delivered.filter((d) => d.delivery === "show").map((d) => d.insight);
  const heldCount = (kind: "held_quiet" | "held_limit" | "snoozed") =>
    delivered.filter((d) => d.delivery === kind).length;
  const off = delivered.some((d) => d.delivery === "off");
  const doneForYou = inScope(allExecutions, scope)
    .filter((e) => e.status === "completed")
    .slice(0, 4);
  const pending = inScope(allApprovals, scope).filter((a) => a.status === "pending").length;

  return (
    <>
      <PageHeader
        eyebrow={
          now
            ? formatDate(new Date(now).toISOString(), lang, {
                weekday: "long",
                month: "long",
                day: "numeric",
              })
            : t("Today")
        }
        art={artwork.url}
        title={t("Today")}
        demo
        description={t(
          "Everything below is built from the sample items stored in this workspace. No calendar or inbox has been read.",
        )}
      />

      <Surface className="surface-lit mb-12 p-6 sm:p-8">
        <p className="eyebrow mb-3">{business ? t("Business briefing") : t("Morning briefing")}</p>
        <p className="font-editorial text-3xl leading-tight sm:text-4xl">
          {customer
            ? t("{name}, here is where things stand.", { name: customer })
            : t("Here is where things stand.")}
        </p>
        <p className="mt-3 text-sm text-muted-foreground">
          {t("Briefing prepared at {time} · Working hours {start}–{end}", {
            time: calibration.briefingTime,
            start: calibration.workingHours.start,
            end: calibration.workingHours.end,
          })}
        </p>
        <dl className="mt-7 grid grid-cols-3 divide-x divide-hairline border-t border-hairline pt-6">
          {(
            [
              [meetings.length, t("Upcoming")],
              [priorities.length, t("Priorities")],
              [pending, t("To approve")],
            ] as const
          ).map(([value, label]) => (
            <div key={label} className="px-4 first:pl-0 sm:px-6">
              <dd className="font-display text-5xl tabular-nums sm:text-6xl">{value}</dd>
              <dt className="mt-2 text-xs text-muted-foreground sm:text-sm">{label}</dt>
            </div>
          ))}
        </dl>
      </Surface>

      <Section
        title={t("Proactive suggestions")}
        {...(proactive ? { action: <DemoTag>{t("Sample data")}</DemoTag> } : {})}
      >
        <Gate feature="insights.proactive">
          {off ? (
            <StateView
              kind="empty"
              title={t("Proactive suggestions are turned off")}
              description={t("Trinity will not suggest anything until you turn them back on.")}
              action={
                <Link
                  to="/notifications"
                  className="inline-flex min-h-9 items-center text-sm text-primary-text"
                >
                  {t("Change suggestion settings")}
                </Link>
              }
            />
          ) : insights.length === 0 ? (
            <StateView
              kind="empty"
              title={
                heldCount("held_quiet") > 0
                  ? t("Quiet hours are on")
                  : t("No suggestions right now")
              }
              description={
                heldCount("held_quiet") > 0
                  ? t("{n} suggestions are waiting until your quiet hours end.", {
                      n: heldCount("held_quiet"),
                    })
                  : t(
                      "When something is worth your attention, it appears here with the reasoning behind it.",
                    )
              }
            />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {insights.map((i) => (
                <InsightCard key={i.id} insight={i} />
              ))}
            </div>
          )}
          {!off && (heldCount("held_limit") > 0 || heldCount("snoozed") > 0) ? (
            <p role="status" className="mt-4 text-sm text-muted-foreground">
              {heldCount("held_limit") > 0
                ? t("{n} more are waiting. Your setting shows up to {limit} at a time.", {
                    n: heldCount("held_limit"),
                    limit: FREQUENCY_LIMIT[notifications.frequency],
                  })
                : null}{" "}
              {heldCount("snoozed") > 0 ? t("{n} snoozed.", { n: heldCount("snoozed") }) : null}
            </p>
          ) : null}
        </Gate>
      </Section>

      <div className="grid gap-x-8 lg:grid-cols-2">
        <Section title={business ? t("Upcoming meetings") : t("Upcoming appointments")}>
          <Rows items={meetings} empty={t("Nothing scheduled.")} />
        </Section>
        <Section
          title={business ? t("Business priorities") : t("Daily priorities")}
          action={
            <Link
              to={business ? "/workspace/business" : "/workspace/personal"}
              className="inline-flex min-h-6 items-center text-sm text-primary-text"
            >
              {t("Open workspace")}
            </Link>
          }
        >
          <Rows items={priorities} checkable empty={t("No open tasks.")} />
        </Section>
        <Section title={t("Important deadlines")} description={t("Due within seven days")}>
          <Rows items={deadlines} empty={t("No deadlines this week.")} />
        </Section>
        <Section title={business ? t("Goals and projects") : t("Personal goals")}>
          <Rows items={business ? [...goals, ...projects] : goals} empty={t("No goals yet.")} />
        </Section>
        {business ? (
          <Section title={t("Opportunities")}>
            <Rows items={opportunities} empty={t("No opportunities recorded.")} />
          </Section>
        ) : (
          <Section title={t("Routine reminders")}>
            <Rows items={routines} checkable empty={t("No routines yet.")} />
          </Section>
        )}
        <Section
          title={t("Active automations")}
          action={
            <Link
              to="/actions"
              search={{ tab: "routines" }}
              className="inline-flex min-h-6 items-center text-sm text-primary-text"
            >
              {t("Manage")}
            </Link>
          }
        >
          {activeAutomations.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">
              {t("No automation is enabled in this context.")}
            </p>
          ) : (
            <ul className="grid">
              {activeAutomations.map((a) => (
                <li
                  key={a.id}
                  className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline py-2 last:border-b-0"
                >
                  <span className="truncate text-sm">{a.name}</span>
                  <span className="text-xs text-muted-foreground">{a.trigger}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Section
        title={t("Done on your behalf")}
        description={t("Sample runs only. Nothing was actually carried out for you.")}
      >
        {doneForYou.length === 0 ? (
          <StateView kind="empty" title={t("Nothing has been done on your behalf")} />
        ) : (
          <ul className="grid gap-2">
            {doneForYou.map((e) => (
              <li
                key={e.id}
                className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-4"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{tx(e.title)}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{tx(e.detail)}</p>
                </div>
                <span className="text-xs text-muted-foreground">{formatDate(e.at, lang)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t("Notifications and quiet hours")}>
        <Surface>
          <NotificationPreferences />
        </Surface>
      </Section>
    </>
  );
}
