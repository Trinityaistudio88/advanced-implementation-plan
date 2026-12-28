import {
  Compass,
  Feather,
  Flame,
  Minus,
  Palette,
  Plane,
  Rocket,
  ShieldCheck,
  Smile,
  Target,
} from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { ChoiceChip, RadioCard, RovingGroup } from "@/design-system/ui";
import { OBJECTIVES } from "@/domain/personalization";
import type { AssistantTuning, AutonomyMode, Personality } from "@/domain/types";
import { useI18n } from "@/i18n";
import { services } from "@/services";
import { useApp } from "@/store/store";

export const PERSONALITIES: {
  id: Personality;
  title: string;
  description: string;
  icon: typeof Target;
}[] = [
  {
    id: "executive",
    title: "Executive",
    description: "Strategic, direct and professional.",
    icon: Target,
  },
  {
    id: "friendly",
    title: "Friendly",
    description: "Conversational, warm and supportive.",
    icon: Smile,
  },
  {
    id: "coach",
    title: "Coach",
    description: "Motivating and accountability-focused.",
    icon: Flame,
  },
  { id: "minimal", title: "Minimal", description: "Precise and concise.", icon: Minus },
  { id: "creative", title: "Creative", description: "Expressive and imaginative.", icon: Palette },
];

export function PersonalityPicker() {
  const { t } = useI18n();
  const value = useApp((s) => s.assistant.personality);
  return (
    <RovingGroup role="radiogroup" label={t("Personality")} className="grid gap-2 sm:grid-cols-2">
      {PERSONALITIES.map((p) => (
        <RadioCard
          key={p.id}
          selected={value === p.id}
          onSelect={() => services.profile.updateAssistant({ personality: p.id })}
          title={t(p.title)}
          description={t(p.description)}
          icon={<p.icon className="size-4" aria-hidden />}
        />
      ))}
    </RovingGroup>
  );
}

const TUNING: { key: keyof AssistantTuning; label: string; low: string; high: string }[] = [
  { key: "length", label: "Communication length", low: "Brief", high: "Detailed" },
  { key: "formality", label: "Formality", low: "Casual", high: "Formal" },
  { key: "humor", label: "Humor", low: "Serious", high: "Playful" },
  { key: "initiative", label: "Initiative", low: "Waits for you", high: "Suggests often" },
  { key: "challenge", label: "Degree of challenge", low: "Agreeable", high: "Pushes back" },
];

/** Fine-tuning sliders. Stored now; they will shape live replies once a provider is connected. */
export function TuningControls() {
  const { t } = useI18n();
  const tuning = useApp((s) => s.assistant.tuning);
  return (
    <div className="grid gap-6">
      {TUNING.map((row) => (
        <div key={row.key}>
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <span id={`tune-${row.key}`} className="text-sm font-medium">
              {t(row.label)}
            </span>
            <span className="text-xs text-muted-foreground">
              {t(row.low)} — {t(row.high)}
            </span>
          </div>
          <Slider
            aria-label={t(row.label)}
            value={[tuning[row.key]]}
            min={0}
            max={100}
            step={10}
            onValueChange={(v) =>
              services.profile.updateAssistant({ tuning: { ...tuning, [row.key]: v[0] ?? 0 } })
            }
          />
        </div>
      ))}
    </div>
  );
}

export const AUTONOMY: {
  id: AutonomyMode;
  title: string;
  description: string;
  icon: typeof Target;
}[] = [
  {
    id: "copilot",
    title: "COPILOT",
    description: "Suggests, drafts and prepares actions. You stay directly involved in everything.",
    icon: Compass,
  },
  {
    id: "assistant",
    title: "ASSISTANT",
    description:
      "Carries out routine actions you have explicitly authorized and asks for approval where necessary.",
    icon: Plane,
  },
  {
    id: "autopilot",
    title: "AUTOPILOT",
    description:
      "Runs workflows you approved beforehand, inside the boundaries, budgets and permission rules you set.",
    icon: Rocket,
  },
];

export function AutonomyPicker() {
  const { t } = useI18n();
  const value = useApp((s) => s.preferences.autonomy);
  return (
    <div>
      <RovingGroup role="radiogroup" label={t("Autonomy mode")} className="grid gap-2">
        {AUTONOMY.map((a) => (
          <RadioCard
            key={a.id}
            selected={value === a.id}
            onSelect={() => services.profile.updatePreferences({ autonomy: a.id })}
            title={t(a.title)}
            description={t(a.description)}
            icon={<a.icon className="size-4" aria-hidden />}
          />
        ))}
      </RovingGroup>
      <p className="mt-4 flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary-text" aria-hidden />
        {t(
          "In every mode, purchases, transfers, consequential messages, access changes and irreversible actions still need your approval. Permissions, action history and the emergency pause are always available.",
        )}
      </p>
    </div>
  );
}

/** What the customer wants help with. Several can be chosen; the whole app adapts to them. */
export function ObjectivePicker() {
  const { t } = useI18n();
  const objectives = useApp((s) => s.preferences.objectives);
  const toggle = (id: string) =>
    services.profile.updatePreferences({
      objectives: objectives.includes(id)
        ? objectives.filter((x) => x !== id)
        : [...objectives, id],
    });
  return (
    <div
      role="group"
      aria-label={t("What do you want help with?")}
      className="flex flex-wrap gap-2"
    >
      {OBJECTIVES.map((o) => (
        <ChoiceChip key={o.id} selected={objectives.includes(o.id)} onClick={() => toggle(o.id)}>
          {objectives.includes(o.id) ? (
            <Feather className="size-3.5 text-primary-text" aria-hidden />
          ) : null}
          {t(o.label)}
        </ChoiceChip>
      ))}
    </div>
  );
}
