import { Link, useNavigate } from "@tanstack/react-router";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfidenceTag, Pill } from "@/design-system/ui";
import { INSIGHT_CATEGORY_LABEL } from "@/domain/insights";
import type { ProactiveInsight } from "@/domain/types";
import { useI18n } from "@/i18n";
import { services } from "@/services";
import { openUpgrade } from "@/shell/ui-store";

const URGENCY = { high: "High priority", normal: "Normal priority", low: "Low priority" } as const;

/** What Trinity noticed, why it matters, why now, the suggested action and its expected benefit. */
export function InsightCard({ insight }: { insight: ProactiveInsight }) {
  const { t, tx } = useI18n();
  const navigate = useNavigate();
  const rows: [string, string][] = [
    [t("Why it matters"), tx(insight.why)],
    [t("Why now"), tx(insight.whyNow)],
    [t("Suggested action"), tx(insight.action)],
    [t("Expected benefit"), tx(insight.benefit)],
  ];
  const approve = () => {
    const result = services.insights.approve(insight.id);
    if (!result.ok)
      toast.error(t("Emergency pause is on"), {
        description: t("Resume the assistant before approving actions."),
      });
    else
      toast(t("Suggestion accepted"), {
        description: t(
          "The next step is in Actions. Nothing leaves the app in this demonstration.",
        ),
      });
  };
  const toTask = () => {
    if (services.insights.toTask(insight.id).ok) toast.success(t("Added to your tasks"));
  };
  const toRoutine = () => {
    const result = services.insights.toAutomation(insight.id);
    if (result.ok)
      void navigate({ to: "/actions", search: { tab: "builder", prompt: result.value.prompt } });
    else openUpgrade("automation.builder");
  };
  const open = insight.status === "new" || insight.status === "postponed";

  return (
    <article className="surface p-5">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Pill tone="primary">{t(INSIGHT_CATEGORY_LABEL[insight.category])}</Pill>
        <Pill tone={insight.urgency === "high" ? "warning" : "neutral"}>
          {t(URGENCY[insight.urgency])}
        </Pill>
      </div>
      <h3 className="mt-3 text-lg font-semibold leading-snug tracking-tight">
        {tx(insight.noticed)}
      </h3>
      <dl className="mt-4 grid gap-3">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-0.5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
            <dt className="text-xs text-muted-foreground sm:pt-0.5">{label}</dt>
            <dd className="text-sm leading-relaxed">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <ConfidenceTag value={insight.confidence} />
        <Pill tone={insight.approvalRequired ? "primary" : "neutral"}>
          {insight.approvalRequired
            ? t("Approval required before acting")
            : t("No external action involved")}
        </Pill>
      </div>
      {open ? (
        <div className="mt-5 flex flex-wrap gap-2">
          <Button size="sm" onClick={approve}>
            {t("Accept")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              services.insights.snooze(insight.id, 24);
              toast(t("Snoozed until tomorrow"));
            }}
          >
            {t("Snooze")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => services.insights.dismiss(insight.id)}>
            {t("Dismiss")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" aria-label={t("More options for this suggestion")}>
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                className="min-h-10"
                onSelect={() => void navigate({ to: "/", search: { ask: tx(insight.action) } })}
              >
                {t("Ask Trinity")}
              </DropdownMenuItem>
              <DropdownMenuItem className="min-h-10" onSelect={toTask}>
                {t("Turn into a task")}
              </DropdownMenuItem>
              <DropdownMenuItem className="min-h-10" onSelect={toRoutine}>
                {t("Turn into a routine")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="min-h-10"
                onSelect={() => services.insights.snooze(insight.id, 24 * 7)}
              >
                {t("Snooze for a week")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="min-h-10"
                onSelect={() => void navigate({ to: "/notifications" })}
              >
                {t("Change suggestion settings")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : (
        <p role="status" className="mt-5 text-sm text-muted-foreground">
          {insight.status === "approved" ? (
            <>
              {t("Accepted.")}{" "}
              <Link to="/actions" className="text-primary-text">
                {t("Review in Actions")}
              </Link>
            </>
          ) : (
            t("Dismissed.")
          )}
        </p>
      )}
    </article>
  );
}
