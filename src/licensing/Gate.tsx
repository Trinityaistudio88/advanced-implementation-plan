import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ENTITLEMENTS, hasFeature, requiredTier, type Feature } from "@/domain/entitlements";
import type { Tier } from "@/domain/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { openUpgrade } from "@/shell/ui-store";
import { useApp } from "@/store/store";

export const TIER_NAME: Record<Tier, string> = { essential: "ESSENTIAL", pro: "PRO", omni: "OMNI" };

export function useEntitlement(feature: Feature): boolean {
  const tier = useApp((s) => s.license.tier);
  return hasFeature(tier, feature);
}

export function TierBadge({ tier, className }: { tier: Tier; className?: string }) {
  return (
    <span
      className={cn(
        "rounded-full border border-border px-2 py-0.5 text-[0.625rem] font-semibold tracking-[0.14em] text-muted-foreground",
        className,
      )}
    >
      {TIER_NAME[tier]}
    </span>
  );
}

/** A calm invitation to upgrade. The rest of the screen keeps working. */
export function UpgradeHint({
  feature,
  compact,
  className,
}: {
  feature: Feature;
  compact?: boolean;
  className?: string;
}) {
  const { t, tx } = useI18n();
  const tier = requiredTier(feature);
  const label = tx(ENTITLEMENTS.find((e) => e.feature === feature)?.label);
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => openUpgrade(feature)}
        className={cn(
          "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border px-3 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground",
          className,
        )}
      >
        <Lock className="size-3" aria-hidden />
        {t("Included in {tier}", { tier: TIER_NAME[tier] })}
      </button>
    );
  }
  return (
    <div
      className={cn(
        "surface flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0">
        <p className="eyebrow mb-2">TRINITY ONE {TIER_NAME[tier]}</p>
        <p className="text-sm font-medium">{label}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Upgrading keeps your account, memory and settings exactly as they are.")}
        </p>
      </div>
      <Button variant="outline" className="shrink-0" onClick={() => openUpgrade(feature)}>
        {t("See what {tier} adds", { tier: TIER_NAME[tier] })}
      </Button>
    </div>
  );
}

export function Gate({
  feature,
  children,
  fallback,
}: {
  feature: Feature;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const allowed = useEntitlement(feature);
  if (allowed) return <>{children}</>;
  return <>{fallback ?? <UpgradeHint feature={feature} />}</>;
}
