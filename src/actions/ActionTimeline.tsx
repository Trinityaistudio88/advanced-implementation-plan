import { AlertTriangle, Check, Circle, Loader2, Pause, X } from "lucide-react";
import {
  ACTION_STATE_LABEL,
  happyPath,
  type ActionState,
  type TrinityAction,
} from "@/domain/actions";
import { formatDate, useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

const OFF_PATH: readonly ActionState[] = ["failed", "recovery_pending", "paused", "cancelled"];

/**
 * One timeline for every action: what Trinity intends, where it is now, what needs
 * approval, what finished and what happens next. Status is shown with an icon and
 * a word, never by color alone.
 */
export function ActionTimeline({ action, compact }: { action: TrinityAction; compact?: boolean }) {
  const { t, lang } = useI18n();
  const reached = new Map(action.history.map((h) => [h.status, h.at]));
  const path = happyPath(action.approvalRequired);
  const detour = action.history.filter((h) => OFF_PATH.includes(h.status)).map((h) => h.status);
  const steps: ActionState[] = [
    ...path.filter((x) => reached.has(x)),
    ...new Set(detour),
    ...path.filter((x) => !reached.has(x)),
  ];
  const stopped = action.status === "cancelled" || action.status === "failed";

  return (
    <ol aria-label={t("Action timeline")} className={cn("grid", compact ? "gap-1.5" : "gap-2.5")}>
      {steps.map((step) => {
        const at = reached.get(step);
        const current = action.status === step;
        const done = at !== undefined && !current;
        const upcoming = at === undefined;
        if (upcoming && stopped) return null;
        const Icon = current
          ? step === "failed"
            ? AlertTriangle
            : step === "paused"
              ? Pause
              : step === "cancelled"
                ? X
                : step === "completed_verified"
                  ? Check
                  : step === "awaiting_approval"
                    ? Circle
                    : Loader2
          : done
            ? Check
            : Circle;
        return (
          <li
            key={step}
            aria-current={current ? "step" : undefined}
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-sm"
          >
            <span
              className={cn(
                "flex size-5 items-center justify-center rounded-full",
                current
                  ? step === "failed"
                    ? "bg-destructive/15 text-destructive"
                    : "bg-primary/15 text-primary-text"
                  : done
                    ? "bg-success/15 text-success"
                    : "text-muted-foreground/50",
              )}
            >
              <Icon
                aria-hidden
                className={cn("size-3", current && Icon === Loader2 && "animate-spin")}
              />
            </span>
            <span
              className={cn(
                upcoming ? "text-muted-foreground" : current ? "font-medium" : undefined,
              )}
            >
              {t(ACTION_STATE_LABEL[step])}
              <span className="sr-only">
                {" "}
                — {current ? t("Current step") : done ? t("Done") : t("Next")}
              </span>
            </span>
            <span className="text-xs text-muted-foreground">
              {at
                ? formatDate(at, lang, { hour: "numeric", minute: "2-digit", second: "2-digit" })
                : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
