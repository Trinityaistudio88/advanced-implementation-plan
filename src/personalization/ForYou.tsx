import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { forYou, LIFE_AREAS, type LifeArea } from "@/domain/life";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { useApp } from "@/store/store";

const LABEL: Record<LifeArea, string> = {
  business: "Business",
  family: "Family",
  health: "Habits",
  money: "Money",
  learning: "Learning",
  home: "Home life",
};

const NONE: string[] = [];

export function AreaPicker() {
  const { t } = useI18n();
  const areas = useApp((s) => s.preferences.lifeAreas) ?? NONE;
  const toggle = (a: LifeArea) =>
    services.profile.updatePreferences({
      lifeAreas: areas.includes(a) ? areas.filter((x) => x !== a) : [...areas, a].slice(-3),
    });
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {LIFE_AREAS.map((a) => (
        <button
          key={a}
          type="button"
          aria-pressed={areas.includes(a)}
          onClick={() => toggle(a)}
          className={cn(
            "min-h-11 cursor-pointer rounded-full border px-4 text-sm transition-colors",
            areas.includes(a)
              ? "border-primary bg-primary/15 text-foreground"
              : "border-border text-muted-foreground hover:border-primary/50",
          )}
        >
          {t(LABEL[a])}
        </button>
      ))}
    </div>
  );
}

export function ForYou({ onAsk, busy }: { onAsk: (text: string) => void; busy: boolean }) {
  const { t, lang } = useI18n();
  const areas = useApp((s) => s.preferences.lifeAreas) ?? NONE;
  // The hour is only known in the browser.
  const [hour, setHour] = useState<number | null>(null);
  useEffect(() => setHour(new Date().getHours()), []);
  if (hour === null) return null;
  const l = lang === "es" ? "es" : "en";
  return (
    <section aria-label={t("For you now")} className="mt-10">
      <h2 className="text-lg font-semibold tracking-tight">{t("For you now")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t("Pick up to three parts of your life.")}
      </p>
      <AreaPicker />
      <ul className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {forYou(areas, hour).map((r, i) => (
          <li key={r.id} className="rise" style={{ animationDelay: `${i * 70}ms` }}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onAsk(r.prompt[l])}
              className="surface surface-lit lift flex h-full min-h-28 w-full cursor-pointer flex-col justify-between gap-3 p-4 text-left disabled:opacity-50"
            >
              <ArrowUpRight className="size-5 self-end text-primary-text" aria-hidden />
              <span className="text-sm font-semibold">{r.title[l]}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
