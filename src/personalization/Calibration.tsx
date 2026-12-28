import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ChoiceChip } from "@/design-system/ui";
import type { ActionKind, Calibration } from "@/domain/types";
import { useI18n } from "@/i18n";
import { services } from "@/services";
import { restoreFocus, setCalibration, useUi } from "@/shell/ui-store";
import { useApp } from "@/store/store";
import { ObjectivePicker } from "./pickers";

const RESPONSIBILITIES = [
  "Work",
  "Family",
  "Health",
  "Household",
  "Studies",
  "Money",
  "A business",
  "Community",
] as const;
const STYLES: [Calibration["informationStyle"], string][] = [
  ["brief", "Short and direct"],
  ["balanced", "Balanced"],
  ["detailed", "Detailed"],
];
const INITIATIVE: [number, string, "minimal" | "balanced" | "frequent"][] = [
  [20, "Wait for me to ask", "minimal"],
  [50, "Suggest sometimes", "balanced"],
  [80, "Suggest often", "frequent"],
];
const ASK_FIRST: [ActionKind, string][] = [
  ["organize", "Reorganize my tasks"],
  ["draft", "Write drafts for me"],
  ["reminder", "Create reminders"],
];

function Question({
  n,
  title,
  hint,
  children,
}: {
  n: number;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="grid gap-3 border-b border-hairline pb-6 last:border-b-0">
      <legend className="mb-1 text-sm font-semibold">
        <span className="mr-2 text-primary-text">{n}</span>
        {title}
      </legend>
      {hint ? <p className="-mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      {children}
    </fieldset>
  );
}

/** Optional quick-start questions. Every answer changes something the customer can see. */
export function CalibrationSheet() {
  const { t } = useI18n();
  const open = useUi((s) => s.calibration);
  const assistant = useApp((s) => s.assistant);
  const notifications = useApp((s) => s.preferences.notifications);
  const c = assistant.calibration;
  const [goal, setGoal] = useState("");
  useEffect(() => {
    if (open) setGoal("");
  }, [open]);

  const set = (patch: Partial<Calibration>) => services.profile.calibrate(patch);
  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  const close = (status: Calibration["status"]) => {
    if (status === "done" && goal.trim())
      services.workspace.addItem({ scope: "personal", category: "goals", title: goal.trim() });
    set({ status });
    setCalibration(false);
    if (status === "done")
      toast.success(t("Answers saved"), { description: t("Your assistant now follows them.") });
  };

  return (
    <Sheet open={open} onOpenChange={setCalibration}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(e) => {
          if (restoreFocus("calibration")) e.preventDefault();
        }}
      >
        <SheetHeader className="text-left">
          <SheetTitle className="font-display text-2xl">
            {c.status === "done" ? t("Update your answers") : t("Seven quick questions")}
          </SheetTitle>
          <SheetDescription>
            {t("Optional. Answer what you like, skip the rest, and change anything later.")}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-6 grid gap-6 px-4 pb-6">
          <Question n={1} title={t("What are your most important responsibilities?")}>
            <div className="flex flex-wrap gap-2">
              {RESPONSIBILITIES.map((r) => (
                <ChoiceChip
                  key={r}
                  selected={c.responsibilities.includes(r)}
                  onClick={() => set({ responsibilities: toggle(c.responsibilities, r) })}
                >
                  {t(r)}
                </ChoiceChip>
              ))}
            </div>
          </Question>
          <Question
            n={2}
            title={t("What would you like more help with?")}
            hint={t("This shapes your home screen, suggestions and recommended routines.")}
          >
            <ObjectivePicker />
          </Question>
          <Question
            n={3}
            title={t("How do you prefer to receive information?")}
            hint={t("Sets how long replies are.")}
          >
            <div className="flex flex-wrap gap-2">
              {STYLES.map(([id, label]) => (
                <ChoiceChip
                  key={id}
                  selected={c.informationStyle === id}
                  onClick={() => set({ informationStyle: id })}
                >
                  {t(label)}
                </ChoiceChip>
              ))}
            </div>
          </Question>
          <Question
            n={4}
            title={t("How much initiative should your assistant take?")}
            hint={t("Sets how many suggestions you see at once.")}
          >
            <div className="flex flex-wrap gap-2">
              {INITIATIVE.map(([value, label, frequency]) => (
                <ChoiceChip
                  key={value}
                  selected={assistant.tuning.initiative === value}
                  onClick={() => {
                    services.profile.updateAssistant({
                      tuning: { ...assistant.tuning, initiative: value },
                    });
                    services.profile.updatePreferences({
                      notifications: { ...notifications, frequency },
                    });
                  }}
                >
                  {t(label)}
                </ChoiceChip>
              ))}
            </div>
          </Question>
          <Question
            n={5}
            title={t("What is your main goal right now?")}
            hint={t("Saved as a goal in your personal workspace.")}
          >
            <Input
              aria-label={t("What is your main goal right now?")}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              maxLength={80}
              placeholder={t("For example: finish my certification")}
              className="h-11"
            />
          </Question>
          <Question
            n={6}
            title={t("When do you prefer to receive briefings?")}
            hint={t("Shown on Today, together with your working hours.")}
          >
            <div className="grid max-w-sm grid-cols-3 gap-3">
              <label className="grid gap-1.5 text-xs text-muted-foreground">
                {t("Briefing")}
                <Input
                  type="time"
                  value={c.briefingTime}
                  onChange={(e) => set({ briefingTime: e.target.value })}
                />
              </label>
              <label className="grid gap-1.5 text-xs text-muted-foreground">
                {t("Work starts")}
                <Input
                  type="time"
                  value={c.workingHours.start}
                  onChange={(e) =>
                    set({ workingHours: { ...c.workingHours, start: e.target.value } })
                  }
                />
              </label>
              <label className="grid gap-1.5 text-xs text-muted-foreground">
                {t("Work ends")}
                <Input
                  type="time"
                  value={c.workingHours.end}
                  onChange={(e) =>
                    set({ workingHours: { ...c.workingHours, end: e.target.value } })
                  }
                />
              </label>
            </div>
          </Question>
          <Question
            n={7}
            title={t("What should your assistant never do without asking?")}
            hint={t(
              "Purchases, transfers, messages, access changes and irreversible actions always ask. Add anything else here.",
            )}
          >
            <div className="flex flex-wrap gap-2">
              {ASK_FIRST.map(([kind, label]) => (
                <ChoiceChip
                  key={kind}
                  selected={c.neverWithoutAsking.includes(kind)}
                  onClick={() => set({ neverWithoutAsking: toggle(c.neverWithoutAsking, kind) })}
                >
                  {t(label)}
                </ChoiceChip>
              ))}
            </div>
          </Question>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => close("done")}>{t("Save answers")}</Button>
            {c.status !== "done" ? (
              <>
                <Button variant="outline" onClick={() => close("later")}>
                  {t("Complete later")}
                </Button>
                <Button variant="ghost" onClick={() => close("skipped")}>
                  {t("Skip")}
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
