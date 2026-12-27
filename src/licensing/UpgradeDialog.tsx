import { useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DemoTag, RovingGroup } from "@/design-system/ui";
import { featuresIntroducedBy, requiredTier, tierRank, TIER_ORDER, TIER_PRICE } from "@/domain/entitlements";
import type { Tier } from "@/domain/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { closeUpgrade, restoreFocus, useUi } from "@/shell/ui-store";
import { useApp } from "@/store/store";
import { TIER_NAME } from "./Gate";

export function UpgradeDialog() {
  const { t, tx } = useI18n();
  const { open, feature } = useUi((s) => s.upgrade);
  const current = useApp((s) => s.license.tier);
  const suggested: Tier = feature ? requiredTier(feature) : (TIER_ORDER[Math.min(2, tierRank(current) + 1)] ?? "omni");
  const [picked, setPicked] = useState<Tier | null>(null);
  const [busy, setBusy] = useState(false);
  const target = picked ?? suggested;
  const options = TIER_ORDER.filter((x) => tierRank(x) > tierRank(current));

  const upgrade = async () => {
    setBusy(true);
    await services.license.changeTier(target);
    setBusy(false);
    setPicked(null);
    closeUpgrade();
    toast.success(t("Demonstration upgrade applied: {tier}", { tier: TIER_NAME[target] }), { description: t("No payment was taken. Your account, memory and settings are unchanged.") });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setPicked(null);
          closeUpgrade();
        }
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" onCloseAutoFocus={(e) => { if (restoreFocus("upgrade")) e.preventDefault(); }}>
        <DialogHeader>
          <div className="mb-2">
            <DemoTag />
          </div>
          <DialogTitle className="font-display text-2xl">{options.length ? t("Upgrade your intelligence") : t("You have every tier")}</DialogTitle>
          <DialogDescription>
            {options.length
              ? t("Same app, same account. Upgrading keeps your account, memory and settings exactly as they are.")
              : t("TRINITY ONE OMNI already includes everything in this release.")}
          </DialogDescription>
        </DialogHeader>
        {options.length ? (
          <>
            <RovingGroup role="radiogroup" label={t("Choose a tier")} className="grid gap-2">
              {options.map((tier) => (
                <button
                  key={tier}
                  type="button"
                  role="radio"
                  aria-checked={tier === target}
                  onClick={() => setPicked(tier)}
                  className={cn("cursor-pointer rounded-2xl border p-4 text-left transition-colors", tier === target ? "border-primary bg-primary/8" : "border-border hover:border-input")}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-display text-lg">TRINITY ONE {TIER_NAME[tier]}</span>
                    <span className="text-sm text-muted-foreground">${TIER_PRICE[tier]}</span>
                  </div>
                  <ul className="mt-3 grid gap-1.5">
                    {featuresIntroducedBy(tier).map((e) => (
                      <li key={e.feature} className={cn("flex items-start gap-2 text-sm", e.feature === feature ? "text-foreground" : "text-muted-foreground")}>
                        <Check className="mt-0.5 size-3.5 shrink-0 text-primary-text" aria-hidden />
                        {tx(e.label)}
                      </li>
                    ))}
                  </ul>
                </button>
              ))}
            </RovingGroup>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("Prices are provisional one-time license amounts. Payments are not connected in this release, so this button only switches the demonstration tier. Managed AI usage and cloud services may be billed separately.")}
            </p>
            <Button onClick={upgrade} disabled={busy}>
              {busy ? t("Switching…") : t("Switch demonstration to {tier}", { tier: TIER_NAME[target] })}
            </Button>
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
