import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Pill, Section, Surface } from "@/design-system/ui";
import { TIER_ORDER, tierRank } from "@/domain/entitlements";
import { personalize } from "@/domain/personalization";
import { formatMoney, ownsPack, productBySku, tierQuote } from "@/domain/pricing";
import { useI18n } from "@/i18n";
import { PlanCard } from "@/licensing/commerce";
import { TIER_NAME } from "@/licensing/Gate";
import { useApp } from "@/store/store";
import artwork from "@/assets/art/plans.webp.asset.json";

export const Route = createFileRoute("/plans")({
  head: () => ({
    meta: [
      { title: "Plans — TRINITY ONE" },
      {
        name: "description",
        content:
          "Compare TRINITY ONE Essential, Pro and Omni. Upgrade for the difference in price and keep your account, memory and settings.",
      },
      { property: "og:title", content: "Plans — TRINITY ONE" },
      {
        property: "og:description",
        content: "Essential, Pro and Omni: one app, one account, upgrade for the difference.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Plans,
});

const CLOUD: [string, string][] = [
  ["Managed AI usage", "Trinity-provided intelligence, billed by usage."],
  ["Hosted workflows", "Routines that keep running when your devices are off."],
  ["Encrypted sync and backup", "Your intelligence available on every device."],
  ["Premium support", "Priority help from the Trinity team."],
];

function Plans() {
  const { t, lang } = useI18n();
  const tier = useApp((s) => s.license.tier);
  const objectives = useApp((s) => s.preferences.objectives);
  const packOwned = useApp((s) => ownsPack(s.ownedPacks, "quickstart"));
  const fit = personalize(objectives, tier);
  // A plan is recommended only when it is above the current one and the customer chose objectives that need it.
  const recommended =
    objectives.length > 0 && tierRank(fit.recommendedTier) > tierRank(tier)
      ? fit.recommendedTier
      : null;
  const pack = productBySku("TRI-PACK-QUICKSTART");

  return (
    <>
      <PageHeader
        art={artwork.url}
        eyebrow={t("Plans")}
        title={t("One app. Three levels.")}
        demo
        description={t(
          "Every tier uses the same app, account and personal intelligence. Changing tier never reinstalls anything or removes a memory.",
        )}
      />

      {recommended ? (
        <Surface className="mb-6 border-success/40">
          <p className="text-sm font-semibold">
            {t("{tier} fits what you told us", { tier: TIER_NAME[recommended] })}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Because you chose: {list}.", { list: fit.reasons.map((r) => t(r)).join(", ") })}
          </p>
        </Surface>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-3">
        {TIER_ORDER.map((x) => {
          const quote = tierQuote(tier, x);
          return (
            <PlanCard
              key={x}
              tier={x}
              current={x === tier}
              recommended={x === recommended}
              quote={quote}
              action={
                quote ? (
                  <Button
                    asChild
                    variant={x === recommended || !recommended ? "default" : "outline"}
                  >
                    <Link to="/checkout" search={{ tier: x }}>
                      {t("Upgrade for {price}", { price: formatMoney(quote.due, lang) })}
                    </Link>
                  </Button>
                ) : undefined
              }
            />
          );
        })}
      </div>
      <p className="mb-10 mt-4 max-w-3xl text-xs leading-relaxed text-muted-foreground">
        {t(
          "Prices are provisional one-time license hypotheses and payments are not connected. Cloud infrastructure, managed AI usage, hosted workflows and premium services may need separate recurring or usage-based plans. A license does not include unlimited AI usage or cloud execution.",
        )}{" "}
        {t("To try another level without the checkout, use the Demonstration controls.")}
      </p>

      <div className="grid gap-x-8 lg:grid-cols-2">
        <Section title={t("Optional add-on")}>
          <Link
            to="/enhancements/quickstart"
            className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-5 transition-colors hover:border-primary/50"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold">{t("QuickStart Automation Pack")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("Twelve ready-to-customize routines with setup guidance.")}
              </p>
              <p className="mt-2">
                {packOwned ? (
                  <Pill tone="success">{t("You own this")}</Pill>
                ) : pack ? (
                  <Pill>
                    {t("{price}, one-time, provisional", { price: formatMoney(pack.price, lang) })}
                  </Pill>
                ) : null}
              </p>
            </div>
            <ArrowRight className="size-4 text-primary-text" aria-hidden />
          </Link>
        </Section>

        <Section title={t("Your license")}>
          <Link
            to="/license"
            className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-5 transition-colors hover:border-primary/50"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold">{t("License center")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("What your plan includes, purchases, devices and account recovery.")}
              </p>
            </div>
            <ArrowRight className="size-4 text-primary-text" aria-hidden />
          </Link>
        </Section>

        <Section
          title={t("Optional cloud services")}
          description={t("Planned services, separate from the one-time license.")}
          className="lg:col-span-2"
        >
          <ul className="grid gap-2 sm:grid-cols-2">
            {CLOUD.map(([name, description]) => (
              <li
                key={name}
                className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4"
              >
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
