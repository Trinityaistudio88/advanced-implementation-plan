import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DemoTag, PageHeader, Pill, Section, StateView, Surface } from "@/design-system/ui";
import { ENTITLEMENTS, featuresIntroducedBy, tierIncludes, tierRank, TIER_ORDER, TIER_PRICE } from "@/domain/entitlements";
import type { Tier } from "@/domain/types";
import { formatDate, useI18n } from "@/i18n";
import { TIER_NAME } from "@/licensing/Gate";
import { cn } from "@/lib/utils";
import { Devices } from "@/security/Devices";
import { services } from "@/services";
import { useApp } from "@/store/store";

export const Route = createFileRoute("/plans")({
  head: () => ({
    meta: [
      { title: "Plan & license — TRINITY ONE" },
      { name: "description", content: "Compare TRINITY ONE Essential, Pro and Omni, manage your license and devices, and upgrade without losing your account, memory or settings." },
      { property: "og:title", content: "Plan & license — TRINITY ONE" },
      { property: "og:description", content: "Essential, Pro and Omni: one app, one account, upgrade any time." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Plans,
});

const TAGLINE: Record<Tier, string> = {
  essential: "A capable personal assistant.",
  pro: "An assistant that learns, anticipates and automates.",
  omni: "Your full intelligent workforce.",
};

const CLOUD: [string, string][] = [
  ["Managed AI usage", "Trinity-provided intelligence, billed by usage."],
  ["Hosted workflows", "Routines that keep running when your devices are off."],
  ["Encrypted sync and backup", "Your intelligence available on every device."],
  ["Premium support", "Priority help from the Trinity team."],
];

function Plans() {
  const { t, tx, lang } = useI18n();
  const license = useApp((s) => s.license);
  const purchases = useApp((s) => s.purchases);
  const [busy, setBusy] = useState<Tier | null>(null);
  const [key, setKey] = useState("");
  const [keyError, setKeyError] = useState(false);

  const change = async (tier: Tier) => {
    setBusy(tier);
    await services.license.changeTier(tier);
    setBusy(null);
    toast.success(t("Demonstration tier: {tier}", { tier: TIER_NAME[tier] }), { description: t("No payment was taken. Your account, memory and settings are unchanged.") });
  };
  const activate = async () => {
    const result = await services.license.activate(key);
    setKeyError(!result.ok);
    if (result.ok) {
      setKey("");
      toast.success(t("Demonstration key recognized: {tier}", { tier: TIER_NAME[result.value.tier] }));
    }
  };

  return (
    <>
      <PageHeader eyebrow={t("Plan & license")} title={t("One app. Three levels.")} demo description={t("Every tier uses the same app, account and personal intelligence. Changing tier never reinstalls anything or removes a memory.")} />

      <div className="grid gap-3 lg:grid-cols-3">
        {TIER_ORDER.map((tier) => {
          const current = license.tier === tier;
          const previous = TIER_ORDER[tierRank(tier) - 1];
          return (
            <article key={tier} aria-label={`TRINITY ONE ${TIER_NAME[tier]}`} aria-current={current ? "true" : undefined} className={cn("surface flex flex-col p-6", current && "border-primary")}>
              <div className="flex items-center justify-between gap-3">
                <p className="eyebrow">TRINITY ONE</p>
                {current ? <Pill tone="primary">{t("Current plan")}</Pill> : null}
              </div>
              <h2 className="font-display mt-2 text-3xl">{TIER_NAME[tier]}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{t(TAGLINE[tier])}</p>
              <p className="mt-5 flex items-baseline gap-2">
                <span className="font-display text-4xl">${TIER_PRICE[tier]}</span>
                <span className="text-xs text-muted-foreground">{t("one-time, provisional")}</span>
              </p>
              <ul className="mt-5 grid flex-1 content-start gap-2">
                {previous ? <li className="text-sm font-medium">{t("Everything in {tier}, plus:", { tier: TIER_NAME[previous] })}</li> : null}
                {featuresIntroducedBy(tier).map((e) => (
                  <li key={e.feature} className="flex items-start gap-2 text-sm text-muted-foreground">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-primary-text" aria-hidden />
                    {tx(e.label)}
                  </li>
                ))}
              </ul>
              <Button className="mt-6" variant={current ? "secondary" : tierRank(tier) > tierRank(license.tier) ? "default" : "outline"} disabled={current || busy !== null} onClick={() => void change(tier)}>
                {current ? t("Current plan") : busy === tier ? t("Switching…") : tierRank(tier) > tierRank(license.tier) ? t("Upgrade (demonstration)") : t("Switch (demonstration)")}
              </Button>
            </article>
          );
        })}
      </div>
      <p className="mb-10 mt-4 max-w-3xl text-xs leading-relaxed text-muted-foreground">
        {t("Prices are provisional one-time license hypotheses and payments are not connected. Cloud infrastructure, managed AI usage, hosted workflows and premium services may need separate recurring or usage-based plans. A license does not include unlimited AI usage or cloud execution.")}
      </p>

      <Section title={t("Feature entitlements")} description={t("What your current plan includes.")}>
        <Surface className="p-0">
          <ul>
            {ENTITLEMENTS.map((e) => {
              const included = tierIncludes(license.tier, e.minTier);
              return (
                <li key={e.feature} className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline px-5 py-2.5 text-sm last:border-b-0">
                  <span className={included ? undefined : "text-muted-foreground"}>{tx(e.label)}</span>
                  {included ? <Pill tone="success">{t("Included")}</Pill> : <Pill>{TIER_NAME[e.minTier]}</Pill>}
                </li>
              );
            })}
          </ul>
        </Surface>
      </Section>

      <div className="grid gap-x-8 lg:grid-cols-2">
        <Section title={t("License")}>
          <Surface>
            <dl className="grid gap-3 text-sm">
              {(
                [
                  [t("Plan"), `TRINITY ONE ${TIER_NAME[license.tier]}`],
                  [t("License key"), license.key],
                  [t("Status"), t("Demonstration license")],
                  [t("Activated"), formatDate(license.activatedAt, lang, { dateStyle: "medium" })],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="break-all">{value}</dd>
                </div>
              ))}
            </dl>
            <form
              className="mt-5 grid gap-2 border-t border-hairline pt-5 sm:grid-cols-[minmax(0,1fr)_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                void activate();
              }}
            >
              <Input aria-label={t("License key")} value={key} onChange={(e) => { setKey(e.target.value); setKeyError(false); }} placeholder="TRINITY-DEMO-OMNI" className="h-11 font-mono uppercase" />
              <Button type="submit" variant="secondary" disabled={!key.trim()}>
                {t("Activate")}
              </Button>
            </form>
            {keyError ? (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {t("This key is not recognized. Demonstration keys look like TRINITY-DEMO-PRO.")}
              </p>
            ) : null}
          </Surface>
        </Section>

        <Section title={t("Purchase history")} action={<DemoTag />}>
          {purchases.length === 0 ? (
            <StateView kind="empty" title={t("No purchases")} description={t("Demonstration tier changes are listed here. No real payment is ever taken.")} />
          ) : (
            <ul className="grid">
              {purchases.map((p) => (
                <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline py-3 text-sm last:border-b-0">
                  <div>
                    <p className="font-medium">TRINITY ONE {TIER_NAME[p.tier]}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(p.at, lang, { dateStyle: "medium", timeStyle: "short" })} · {t("Demonstration — $0 charged")}
                    </p>
                  </div>
                  <span className="text-muted-foreground line-through">${p.amount}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t("Devices")} description={t("Your license follows your account, not a single device.")}>
          <Devices />
        </Section>

        <Section title={t("Optional cloud services")} description={t("Planned services, separate from the one-time license.")}>
          <ul className="grid gap-2">
            {CLOUD.map(([name, description]) => (
              <li key={name} className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{t(name)}</p>
                  <p className="text-xs text-muted-foreground">{t(description)}</p>
                </div>
                <Pill>{t("Planned")}</Pill>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
