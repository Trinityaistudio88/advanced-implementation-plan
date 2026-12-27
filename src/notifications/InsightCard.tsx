import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfidenceTag, Pill } from "@/design-system/ui";
import type { ProactiveInsight } from "@/domain/types";
import { useI18n } from "@/i18n";
import { services } from "@/services";

/** What Trinity noticed, why it matters, why now, the suggested action and its expected benefit. */
export function InsightCard({ insight }: { insight: ProactiveInsight }) {
  const { t, tx } = useI18n();
  const rows: [string, string][] = [
    [t("Why it matters"), tx(insight.why)],
    [t("Why now"), tx(insight.whyNow)],
    [t("Suggested action"), tx(insight.action)],
    [t("Expected benefit"), tx(insight.benefit)],
  ];
  const approve = () => {
    const result = services.insights.approve(insight.id);
    if (!result.ok) toast.error(t("Emergency pause is on"), { description: t("Resume the assistant before approving actions.") });
    else toast(t("Suggestion accepted"), { description: t("The next step is in Actions. Nothing leaves the app in this demonstration.") });
  };
  return (
    <article className="surface p-5">
      <p className="eyebrow mb-2">{t("Trinity noticed")}</p>
      <h3 className="text-base font-semibold leading-snug">{tx(insight.noticed)}</h3>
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
        <Pill tone={insight.approvalRequired ? "primary" : "neutral"}>{insight.approvalRequired ? t("Approval required before acting") : t("No external action involved")}</Pill>
      </div>
      {insight.status === "new" || insight.status === "postponed" ? (
        <div className="mt-5 flex flex-wrap gap-2">
          <Button size="sm" onClick={approve}>
            {t("Approve")}
          </Button>
          {insight.status === "new" ? (
            <Button size="sm" variant="outline" onClick={() => services.insights.postpone(insight.id)}>
              {t("Postpone")}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => services.insights.dismiss(insight.id)}>
            {t("Dismiss")}
          </Button>
        </div>
      ) : (
        <p role="status" className="mt-5 text-sm text-muted-foreground">
          {insight.status === "approved" ? t("Accepted — see Actions for the next step.") : t("Dismissed.")}
        </p>
      )}
    </article>
  );
}
