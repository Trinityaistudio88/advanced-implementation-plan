import { CheckCircle2, ShieldAlert, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Pill } from "@/design-system/ui";
import { isSensitive } from "@/domain/approvals";
import type { ActionApproval } from "@/domain/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { useApp } from "@/store/store";

/**
 * The one confirmation card used everywhere an action needs the customer's decision.
 * It always states the action, destination, information shared, consequences and reversibility.
 */
export function ConfirmationCard({
  approval,
  className,
}: {
  approval: ActionApproval;
  className?: string;
}) {
  const { t, tx } = useI18n();
  const paused = useApp((s) => s.paused);
  const sensitive = isSensitive(approval.kind);
  const rows: [string, string][] = [
    [t("Requested action"), tx(approval.title)],
    [t("Destination"), tx(approval.destination)],
    [t("Information shared"), tx(approval.shared)],
    [t("Consequences"), tx(approval.consequences)],
    [
      t("Reversible"),
      approval.reversible ? t("Yes — it can be undone") : t("No — it cannot be undone"),
    ],
  ];

  const approve = () => {
    const result = services.approvals.approve(approval.id);
    if (!result.ok)
      toast.error(t("Emergency pause is on"), {
        description: t("Resume the assistant before approving actions."),
      });
  };

  return (
    <article
      className={cn("surface p-5", approval.status === "pending" && "border-primary/40", className)}
      aria-label={tx(approval.title)}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Pill tone={sensitive ? "primary" : "neutral"}>
          <ShieldAlert className="size-3.5" aria-hidden />
          {sensitive ? t("Sensitive action — always needs approval") : t("Routine action")}
        </Pill>
      </div>
      <dl className="grid gap-3">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-0.5 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:gap-4">
            <dt className="text-xs text-muted-foreground sm:pt-0.5">{label}</dt>
            <dd className="text-sm leading-relaxed">{value}</dd>
          </div>
        ))}
      </dl>
      {approval.status === "pending" ? (
        <>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={approve} disabled={paused}>
              {t("Approve")}
            </Button>
            <Button variant="outline" onClick={() => services.approvals.decline(approval.id)}>
              {t("Decline")}
            </Button>
          </div>
          {paused ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {t("Approvals are disabled while the emergency pause is on.")}
            </p>
          ) : null}
        </>
      ) : (
        <p
          role="status"
          className={cn(
            "mt-5 flex items-start gap-2 text-sm",
            approval.status === "approved" ? "text-success" : "text-muted-foreground",
          )}
        >
          {approval.status === "approved" ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          ) : (
            <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          {approval.status === "approved"
            ? t("Approved by you. Demonstration: nothing was carried out outside the app.")
            : t("Declined. Nothing was done.")}
        </p>
      )}
    </article>
  );
}
