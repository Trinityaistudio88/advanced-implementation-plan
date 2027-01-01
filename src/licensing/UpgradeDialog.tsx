import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DemoTag, RovingGroup } from "@/design-system/ui";
import { featuresIntroducedBy, requiredTier } from "@/domain/entitlements";
import { upgradeQuotes } from "@/domain/pricing";
import type { Tier } from "@/domain/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { closeUpgrade, restoreFocus, useUi } from "@/shell/ui-store";
import { useApp, useLive } from "@/store/store";
import { PriceBreakdown, useMoney } from "./commerce";
import { TIER_NAME } from "./Gate";

/** Opens only when the customer asks about something their plan does not include. */
export function UpgradeDialog() {
  const { t, tx } = useI18n();
  const navigate = useNavigate();
  const money = useMoney();
  const live = useLive();
  const { open, feature } = useUi((s) => s.upgrade);
  const current = useApp((s) => s.license.tier);
  // Only tiers above the current one are ever offered.
  const quotes = upgradeQuotes(current);
  const needed = feature ? requiredTier(feature) : null;
  const suggested = quotes.find((q) => q.target === needed) ?? quotes[0];
  const [picked, setPicked] = useState<Tier | null>(null);
  const quote = quotes.find((q) => q.target === picked) ?? suggested;

  useEffect(() => {
    if (open && suggested)
      services.analytics.track("upgrade_viewed", { tier: current, target: suggested.target });
    // Recorded once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => {
    setPicked(null);
    closeUpgrade();
  };
  const proceed = () => {
    if (!quote) return;
    services.analytics.track("upgrade_selected", { tier: current, target: quote.target });
    close();
    void navigate({ to: "/checkout", search: { tier: quote.target } });
  };

  if (live)
    return (
      <Dialog open={open} onOpenChange={(o) => (o ? undefined : close())}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">
              {t("Not included in your plan")}
            </DialogTitle>
            <DialogDescription>
              {needed
                ? t("This is part of {tier}. Contact your seller to change your plan.", {
                    tier: TIER_NAME[needed],
                  })
                : t("Contact your seller to change your plan.")}
            </DialogDescription>
          </DialogHeader>
          <Button variant="secondary" onClick={close}>
            {t("Close")}
          </Button>
        </DialogContent>
      </Dialog>
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(e) => {
          if (restoreFocus("upgrade")) e.preventDefault();
        }}
      >
        <DialogHeader>
          <div className="mb-2">
            <DemoTag />
          </div>
          <DialogTitle className="font-display text-2xl">
            {quotes.length ? t("Upgrade your intelligence") : t("You have every tier")}
          </DialogTitle>
          <DialogDescription>
            {quotes.length
              ? t(
                  "Same app, same account. Upgrading keeps your account, memory and settings exactly as they are.",
                )
              : t("TRINITY ONE OMNI already includes everything in this release.")}
          </DialogDescription>
        </DialogHeader>
        {quote ? (
          <>
            <RovingGroup role="radiogroup" label={t("Choose a tier")} className="grid gap-2">
              {quotes.map((q) => (
                <button
                  key={q.target}
                  type="button"
                  role="radio"
                  aria-checked={q.target === quote.target}
                  onClick={() => setPicked(q.target)}
                  className={cn(
                    "cursor-pointer rounded-2xl border p-4 text-left transition-colors",
                    q.target === quote.target
                      ? "border-primary bg-primary/8"
                      : "border-border hover:border-input",
                  )}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-display text-lg">TRINITY ONE {TIER_NAME[q.target]}</span>
                    <span className="text-sm text-muted-foreground">{money(q.due)}</span>
                  </div>
                  <ul className="mt-3 grid gap-1.5">
                    {featuresIntroducedBy(q.target).map((e) => (
                      <li
                        key={e.feature}
                        className={cn(
                          "flex items-start gap-2 text-sm",
                          e.feature === feature ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        <Check className="mt-0.5 size-3.5 shrink-0 text-primary-text" aria-hidden />
                        {tx(e.label)}
                      </li>
                    ))}
                  </ul>
                </button>
              ))}
            </RovingGroup>
            <PriceBreakdown quote={quote} className="rounded-2xl border border-border p-4" />
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t(
                "Prices are provisional one-time license amounts. Payments are not connected in this release, so checkout is a demonstration and nothing is charged. Managed AI usage and cloud services may be billed separately.",
              )}
            </p>
            <Button onClick={proceed}>{t("Continue to demonstration checkout")}</Button>
          </>
        ) : (
          <Button variant="secondary" onClick={closeUpgrade}>
            {t("Close")}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
