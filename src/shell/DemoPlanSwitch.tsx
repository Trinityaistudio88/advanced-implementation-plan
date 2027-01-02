import { ChoiceChip } from "@/design-system/ui";
import { TIER_ORDER } from "@/domain/entitlements";
import { useI18n } from "@/i18n";
import { TIER_NAME } from "@/licensing/Gate";
import { services } from "@/services";
import { useApp } from "@/store/store";

/** In the demonstration only: see any plan's experience at once. */
export function DemoPlanSwitch() {
  const { t } = useI18n();
  const tier = useApp((s) => s.license.tier);
  return (
    <div
      role="group"
      aria-label={t("View as a client on")}
      className="flex flex-wrap items-center justify-center gap-2 px-4 pt-3"
    >
      <span className="text-xs text-muted-foreground max-sm:sr-only">
        {t("View as a client on")}
      </span>
      {TIER_ORDER.map((x) => (
        <ChoiceChip
          key={x}
          selected={tier === x}
          onClick={() => void services.license.changeTier(x)}
        >
          {TIER_NAME[x]}
        </ChoiceChip>
      ))}
    </div>
  );
}
