import {
  CalendarClock,
  GitBranch,
  ListChecks,
  Lock,
  Plug,
  RefreshCcw,
  ShieldAlert,
  Sparkles,
  Timer,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import type { AutomationDraft } from "@/domain/automation-parser";
import { useI18n } from "@/i18n";

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 border-b border-hairline py-3.5 last:border-b-0 sm:grid-cols-[auto_9.5rem_minmax(0,1fr)]">
      <span className="mt-0.5 text-primary-text">{icon}</span>
      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground sm:pt-0.5">
        {label}
      </dt>
      <dd className="col-start-2 mt-1 text-sm leading-relaxed sm:col-start-3 sm:mt-0">
        {children}
      </dd>
    </div>
  );
}

const List = ({ items, empty }: { items: string[]; empty: string }) =>
  items.length ? (
    <ul className="grid gap-1">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  ) : (
    <span className="text-muted-foreground">{empty}</span>
  );

/** The structured, reviewable view of an automation: nothing is hidden from the customer. */
export function AutomationPreview({
  draft,
  activeStep,
}: {
  draft: AutomationDraft;
  activeStep?: number;
}) {
  const { t } = useI18n();
  const cls = "size-4";
  return (
    <dl>
      <Row icon={<Zap className={cls} aria-hidden />} label={t("Trigger")}>
        {draft.trigger}
      </Row>
      <Row icon={<CalendarClock className={cls} aria-hidden />} label={t("Schedule")}>
        {draft.schedule}
      </Row>
      <Row icon={<GitBranch className={cls} aria-hidden />} label={t("Conditions")}>
        <List items={draft.conditions} empty={t("None")} />
      </Row>
      <Row icon={<Plug className={cls} aria-hidden />} label={t("Required integrations")}>
        <List items={draft.integrations} empty={t("None — works inside Trinity only")} />
      </Row>
      <Row icon={<ListChecks className={cls} aria-hidden />} label={t("Workflow steps")}>
        <ol className="grid gap-1.5">
          {draft.steps.map((s, i) => (
            <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)]">
              <span
                className={
                  activeStep !== undefined && i < activeStep
                    ? "text-success"
                    : activeStep === i
                      ? "text-primary-text"
                      : "text-muted-foreground"
                }
              >
                {activeStep !== undefined && i < activeStep ? "✓" : i + 1}
              </span>
              <span className={activeStep === i ? "font-medium" : undefined}>{s}</span>
            </li>
          ))}
        </ol>
      </Row>
      <Row icon={<Sparkles className={cls} aria-hidden />} label={t("Expected outputs")}>
        <List items={draft.outputs} empty={t("None")} />
      </Row>
      <Row icon={<Lock className={cls} aria-hidden />} label={t("Permissions")}>
        <List items={draft.permissions} empty={t("None")} />
      </Row>
      <Row icon={<Timer className={cls} aria-hidden />} label={t("Estimated usage")}>
        {draft.estimatedUsage}
      </Row>
      <Row icon={<ShieldAlert className={cls} aria-hidden />} label={t("Approval requirements")}>
        <List
          items={draft.approvals}
          empty={t("No step needs approval beyond your autonomy settings")}
        />
      </Row>
      <Row icon={<RefreshCcw className={cls} aria-hidden />} label={t("Error handling")}>
        {draft.errorHandling}
      </Row>
    </dl>
  );
}
