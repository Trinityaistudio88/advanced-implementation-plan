import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { Pill } from "@/design-system/ui";
import { featuresIntroducedBy } from "@/domain/entitlements";
import { formatMoney, type Price, type TierQuote } from "@/domain/pricing";
import type { Tier } from "@/domain/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { TIER_NAME } from "./Gate";

export function useMoney() {
  const { lang } = useI18n();
  return (price: Price) => formatMoney(price, lang);
}

/** List price, credit for what is already owned, and what would be due. One layout everywhere. */
export function PriceBreakdown({ quote, className }: { quote: TierQuote; className?: string }) {
  const { t } = useI18n();
  const money = useMoney();
  const upgrade = quote.credit.amount > 0;
  return (
    <dl className={cn("grid gap-2 text-sm", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-muted-foreground">TRINITY ONE {TIER_NAME[quote.target]}</dt>
        <dd>{money(quote.list)}</dd>
      </div>
      {upgrade ? (
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">{t("Credit for your current license")}</dt>
          <dd>−{money(quote.credit)}</dd>
        </div>
      ) : null}
      <div className="flex items-baseline justify-between gap-3 border-t border-hairline pt-2 font-semibold">
        <dt>{upgrade ? t("Upgrade price") : t("Price")}</dt>
        <dd>{money(quote.due)}</dd>
      </div>
    </dl>
  );
}

export const TIER_TAGLINE: Record<Tier, string> = {
  essential: "A capable personal assistant.",
  pro: "An assistant that learns, anticipates and automates.",
  omni: "Your full intelligent workforce.",
};

/** One plan card for the comparison, the checkout and onboarding. */
export function PlanCard({
  tier,
  current,
  recommended,
  quote,
  action,
  highlight,
  firm,
}: {
  tier: Tier;
  current: boolean;
  recommended?: boolean;
  quote: TierQuote | null;
  action?: ReactNode;
  highlight?: string | null;
  /** True once a real checkout exists for this price. */
  firm?: boolean;
}) {
  const { t, tx } = useI18n();
  const money = useMoney();
  const previous = tier === "pro" ? "essential" : tier === "omni" ? "pro" : null;
  return (
    <article
      aria-label={`TRINITY ONE ${TIER_NAME[tier]}`}
      aria-current={current ? "true" : undefined}
      className={cn(
        "surface flex flex-col p-6",
        (current || recommended) && "surface-lit",
        current && "border-primary/70 shadow-glow",
      )}
    >
      <div className="flex min-h-7 items-center justify-between gap-3">
        <p className="eyebrow">TRINITY ONE</p>
        {current ? (
          <Pill tone="primary">{t("Current plan")}</Pill>
        ) : recommended ? (
          <Pill tone="success">{t("Recommended for you")}</Pill>
        ) : null}
      </div>
      <h2 className="font-display mt-3 text-4xl">{TIER_NAME[tier]}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{t(TIER_TAGLINE[tier])}</p>
      <p className="mt-5 flex flex-wrap items-baseline gap-x-2">
        {quote ? (
          <>
            <span className="font-display text-5xl tabular-nums">{money(quote.due)}</span>
            {quote.credit.amount > 0 ? (
              <span className="text-sm text-muted-foreground line-through">
                {money(quote.list)}
              </span>
            ) : null}
            <span className="text-xs text-muted-foreground">
              {quote.credit.amount > 0
                ? t("to upgrade, provisional")
                : firm
                  ? t("one-time")
                  : t("one-time, provisional")}
            </span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">
            {current ? t("Your plan") : t("Included in your plan")}
          </span>
        )}
      </p>
      <ul className="mt-6 grid flex-1 border-t border-hairline pt-6 content-start gap-2">
        {previous ? (
          <li className="text-sm font-medium">
            {t("Everything in {tier}, plus:", { tier: TIER_NAME[previous] })}
          </li>
        ) : null}
        {featuresIntroducedBy(tier).map((e) => (
          <li
            key={e.feature}
            className={cn(
              "flex items-start gap-2 text-sm",
              e.feature === highlight ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <Check className="mt-0.5 size-3.5 shrink-0 text-primary-text" aria-hidden />
            {tx(e.label)}
          </li>
        ))}
      </ul>
      {action ? <div className="mt-6 grid">{action}</div> : null}
    </article>
  );
}
