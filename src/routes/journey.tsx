import { createFileRoute } from "@tanstack/react-router";
import { Check, Circle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Pill, Section, Surface } from "@/design-system/ui";
import { activationChecklist, milestones, type JourneyStep } from "@/domain/journey";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { NextSteps, StepLink } from "@/personalization/NextSteps";
import { ObjectivePicker } from "@/personalization/pickers";
import { useJourneyInput } from "@/personalization/useJourney";
import { setCalibration } from "@/shell/ui-store";
import { useApp } from "@/store/store";
import artwork from "@/assets/art/journey.webp.asset.json";

export const Route = createFileRoute("/journey")({
  head: () => ({
    meta: [
      { title: "Learning journey — TRINITY ONE" },
      {
        name: "description",
        content:
          "See what your assistant already understands about you and the next useful step, based only on what you have set up.",
      },
      { property: "og:title", content: "Learning journey — TRINITY ONE" },
      {
        property: "og:description",
        content: "What your assistant understands so far, and the next useful step.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Journey,
});

const STATUS = {
  done: ["Reached", "success"],
  in_progress: ["In progress", "primary"],
  not_started: ["Not started", "neutral"],
} as const;
const CALIBRATION = {
  pending: "Not answered yet",
  skipped: "Skipped",
  later: "Saved for later",
  done: "Answered",
} as const;

function Steps({ steps }: { steps: JourneyStep[] }) {
  const { t } = useI18n();
  return (
    <ul className="grid">
      {steps.map((step) => (
        <li
          key={step.id}
          className="grid min-h-12 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 border-b border-hairline last:border-b-0"
        >
          {step.done ? (
            <Check className="size-4 text-success" aria-hidden />
          ) : (
            <Circle className="size-4 text-muted-foreground/50" aria-hidden />
          )}
          {step.done ? (
            <span className="text-sm text-muted-foreground">
              {t(step.label)} <span className="sr-only">— {t("Done")}</span>
            </span>
          ) : (
            <StepLink
              step={step}
              className="grid min-h-12 w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-left text-sm transition-colors hover:text-primary-text"
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function Journey() {
  const { t } = useI18n();
  const input = useJourneyInput();
  const calibration = useApp((s) => s.assistant.calibration.status);
  const list = milestones(input);
  const checklist = activationChecklist(input);

  return (
    <>
      <PageHeader
        art={artwork.url}
        eyebrow={t("Learning journey")}
        title={t("How well Trinity knows you")}
        description={t(
          "Each milestone reflects something you actually set up. There are no scores: a milestone is reached when its steps are done.",
        )}
      />

      <Section
        title={t("Make Trinity more useful")}
        description={t("The next useful setup steps. Dismiss any you do not want.")}
      >
        <NextSteps limit={4} />
      </Section>

      <Section title={t("Milestones")}>
        <ol className="grid gap-3 lg:grid-cols-2">
          {list.map((m, i) => {
            const [label, tone] = STATUS[m.status];
            const done = m.steps.filter((x) => x.done).length;
            return (
              <li
                key={m.id}
                className={cn("surface p-5", m.status === "done" && "border-success/40")}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-display text-3xl text-primary-text tabular-nums">
                    {String(i + 1).padStart(2, "0")}
                  </p>
                  <Pill tone={tone}>{t(label)}</Pill>
                </div>
                <h2 className="mt-3 text-lg font-semibold tracking-tight">{t(m.title)}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{t(m.description)}</p>
                <p className="mt-3 text-xs text-muted-foreground">
                  {t("{done} of {total} steps", { done, total: m.steps.length })}
                </p>
                <div className="mt-2">
                  <Steps steps={m.steps} />
                </div>
              </li>
            );
          })}
        </ol>
      </Section>

      <div className="grid gap-x-8 lg:grid-cols-2">
        <Section
          title={t("What you want help with")}
          description={t(
            "Change these at any time. Home, suggestions and recommended routines follow them.",
          )}
        >
          <ObjectivePicker />
        </Section>
        <Section
          title={t("Quick-start questions")}
          description={t("Seven optional questions that tune replies, briefings and approvals.")}
        >
          <Surface className="flex flex-wrap items-center justify-between gap-3">
            <Pill tone={calibration === "done" ? "success" : "neutral"}>
              {t(CALIBRATION[calibration])}
            </Pill>
            <Button variant="secondary" onClick={() => setCalibration(true)}>
              {calibration === "done" ? t("Update answers") : t("Answer now")}
            </Button>
          </Surface>
        </Section>
        <Section
          title={t("Needed to get started")}
          description={t("These make your assistant usable.")}
        >
          <Steps steps={checklist.required} />
        </Section>
        <Section title={t("Optional improvements")} description={t("Useful, never required.")}>
          <Steps steps={checklist.optional} />
        </Section>
      </div>
    </>
  );
}
