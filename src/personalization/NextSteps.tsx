import { Link } from "@tanstack/react-router";
import { ArrowRight, X } from "lucide-react";
import { nextSuggestions, type JourneyStep } from "@/domain/journey";
import { useI18n } from "@/i18n";
import { services } from "@/services";
import { setCalibration } from "@/shell/ui-store";
import { useApp } from "@/store/store";
import { useJourneyInput } from "./useJourney";

const ROW =
  "grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 pl-5 pr-2 text-left text-sm font-medium transition-colors hover:text-primary-text";

export function StepLink({ step, className }: { step: JourneyStep; className?: string }) {
  const { t } = useI18n();
  const body = (
    <>
      <span className="min-w-0">{t(step.label)}</span>
      <ArrowRight className="size-4 text-primary-text" aria-hidden />
    </>
  );
  if (step.to === "calibration") {
    return (
      <button
        type="button"
        onClick={() => setCalibration(true)}
        className={className ?? `${ROW} w-full cursor-pointer`}
      >
        {body}
      </button>
    );
  }
  return (
    <Link to={step.to} className={className ?? ROW}>
      {body}
    </Link>
  );
}

/** The next useful setup steps. Always a configuration step, never a purchase, and each can be dismissed. */
export function NextSteps({ limit = 3 }: { limit?: number }) {
  const { t } = useI18n();
  const input = useJourneyInput();
  const dismissed = useApp((s) => s.dismissedSuggestions);
  const steps = nextSuggestions(input, dismissed, limit);
  if (steps.length === 0) return null;
  return (
    <ul className="grid gap-2">
      {steps.map((step) => (
        <li key={step.id} className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center">
          <StepLink step={step} />
          <button
            type="button"
            aria-label={t("Dismiss: {name}", { name: t(step.label) })}
            onClick={() => services.profile.dismissSuggestion(step.id)}
            className="flex size-11 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
