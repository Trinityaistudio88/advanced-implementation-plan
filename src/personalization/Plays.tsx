import { useState } from "react";
import { Lock, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hasFeature, type Feature } from "@/domain/entitlements";
import {
  ADVISORS,
  COUNCIL_SEATS,
  PLAY_ANSWER_LIMIT,
  councilRequest,
  playRequest,
  playSample,
  playTier,
  sortedPlays,
  type Play,
} from "@/domain/plays";
import { formatMoney, tierQuote } from "@/domain/pricing";
import { useI18n } from "@/i18n";
import { TierBadge, TIER_NAME } from "@/licensing/Gate";
import { cn } from "@/lib/utils";
import { openUpgrade } from "@/shell/ui-store";
import { useApp } from "@/store/store";

const FEATURE: Partial<Record<string, Feature>> = {
  pro: "plays.business",
  omni: "specialists.advanced",
};

/** One-tap plays for every plan, and the advisor council for the top one. */
export function Plays({ onAsk, busy }: { onAsk: (text: string) => void; busy: boolean }) {
  const { t, tx, lang } = useI18n();
  const tier = useApp((s) => s.license.tier);
  const [open, setOpen] = useState<Play | "council" | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [seats, setSeats] = useState<string[]>(["board-advisor"]);
  const council = hasFeature(tier, "specialists.advanced");
  const l = lang === "es" ? "es" : "en";
  const needed = open === "council" ? "omni" : open ? playTier(open) : null;
  const gate = needed ? FEATURE[needed] : undefined;
  const locked = Boolean(gate && !hasFeature(tier, gate));
  const quote = locked && needed ? tierQuote(tier, needed) : null;
  const sample =
    open === "council"
      ? playSample(councilRequest(["board-advisor", "red-team"], "?") ?? "")
      : open?.sample;
  const request =
    open === "council"
      ? councilRequest(seats, values["question"] ?? "")
      : open
        ? playRequest(open, values, l)
        : null;
  const show = (next: Play | "council") => {
    setValues({});
    setOpen(next);
  };
  const field = (id: string, label: string, example: string) => (
    <label key={id} className="grid gap-1.5 text-sm font-medium">
      {label}
      <Input
        value={values[id] ?? ""}
        maxLength={PLAY_ANSWER_LIMIT}
        placeholder={example}
        onChange={(e) => setValues((v) => ({ ...v, [id]: e.target.value }))}
      />
    </label>
  );
  return (
    <section aria-label={t("One-tap plays")} className="mt-10">
      <h2 className="text-lg font-semibold tracking-tight">{t("One-tap plays")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t("Fill a blank or two and get finished work.")}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => show("council")}
        className="surface surface-lit lift mt-4 grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 p-5 text-left disabled:opacity-50"
      >
        <span className="medallion size-12">
          <Users className="size-5" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block font-semibold">{t("Advisor council")}</span>
          <span className="block text-sm text-muted-foreground">
            {t("Put one hard question to up to three experts.")}
          </span>
        </span>
        {council ? (
          <Sparkles className="size-5 text-primary-text" aria-hidden />
        ) : (
          <TierBadge tier="omni" />
        )}
      </button>
      <ul className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {sortedPlays().map((p, i) => {
          const needed = playTier(p);
          const feature = FEATURE[needed];
          const locked = Boolean(feature && !hasFeature(tier, feature));
          return (
            <li key={p.id} className="rise" style={{ animationDelay: `${i * 50}ms` }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => show(p)}
                className={cn(
                  "surface lift flex h-full min-h-32 w-full cursor-pointer flex-col justify-between gap-3 p-4 text-left disabled:opacity-50",
                  locked && "opacity-70",
                )}
              >
                <span className="flex items-center justify-between">
                  {locked ? (
                    <Lock className="size-4 text-muted-foreground" aria-hidden />
                  ) : (
                    <Sparkles className="size-4 text-primary-text" aria-hidden />
                  )}
                  <TierBadge tier={needed} />
                </span>
                <span>
                  <span className="block text-sm font-semibold">{tx(p.title)}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{tx(p.blurb)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <Dialog open={open !== null} onOpenChange={(o) => (o ? undefined : setOpen(null))}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
          {open && locked ? (
            <div className="grid gap-4">
              <DialogHeader className="text-left">
                <DialogTitle>
                  {open === "council" ? t("Advisor council") : tx(open.title)}
                </DialogTitle>
                <DialogDescription>{t("Here is the kind of result you get.")}</DialogDescription>
              </DialogHeader>
              {sample ? <p className="surface p-4 text-sm">{tx(sample)}</p> : null}
              <Button
                size="lg"
                onClick={() => {
                  setOpen(null);
                  openUpgrade(gate);
                }}
              >
                {t("Unlock with {tier}", { tier: TIER_NAME[needed!] })}
                {quote ? ` · ${formatMoney(quote.due, lang)}` : ""}
              </Button>
              <p className="text-xs text-muted-foreground">{t("Example only, not your data.")}</p>
            </div>
          ) : open ? (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!request || busy) return;
                setOpen(null);
                onAsk(request);
              }}
            >
              <DialogHeader className="text-left">
                <DialogTitle>
                  {open === "council" ? t("Advisor council") : tx(open.title)}
                </DialogTitle>
                <DialogDescription>
                  {open === "council"
                    ? t("Choose up to three advisors, then ask your question.")
                    : tx(open.blurb)}
                </DialogDescription>
              </DialogHeader>
              {open === "council" ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    {ADVISORS.map((a) => {
                      const on = seats.includes(a.name);
                      return (
                        <button
                          key={a.name}
                          type="button"
                          aria-pressed={on}
                          disabled={!on && seats.length >= COUNCIL_SEATS}
                          onClick={() =>
                            setSeats((s) => (on ? s.filter((x) => x !== a.name) : [...s, a.name]))
                          }
                          className={cn(
                            "min-h-11 cursor-pointer rounded-full border px-4 text-sm disabled:opacity-40",
                            on
                              ? "border-primary bg-primary/15"
                              : "border-border text-muted-foreground",
                          )}
                        >
                          {tx(a.title)}
                        </button>
                      );
                    })}
                  </div>
                  {field("question", t("Your question"), t("Should I raise my prices this month?"))}
                </>
              ) : (
                open.fields.map((f) => field(f.id, tx(f.label), tx(f.example)))
              )}
              <Button type="submit" size="lg" disabled={!request || busy}>
                {t("Run it")}
              </Button>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}
