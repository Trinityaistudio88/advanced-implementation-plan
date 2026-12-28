import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ChoiceChip, SettingRow } from "@/design-system/ui";
import { useI18n } from "@/i18n";
import { UpgradeHint, useEntitlement } from "@/licensing/Gate";
import { services } from "@/services";
import { useApp } from "@/store/store";

const CHANNELS = [
  ["insights", "Proactive suggestions"],
  ["approvals", "Approval requests"],
  ["routines", "Routine results"],
  ["health", "Connection and health alerts"],
] as const;

export function NotificationPreferences() {
  const { t } = useI18n();
  const n = useApp((s) => s.preferences.notifications);
  const proactive = useEntitlement("insights.proactive");
  const update = (patch: Partial<typeof n>) =>
    services.profile.updatePreferences({ notifications: { ...n, ...patch } });
  return (
    <div>
      <div className="border-b border-hairline pb-4">
        <p className="mb-3 text-sm font-medium">{t("Notification frequency")}</p>
        <div className="flex flex-wrap gap-2">
          {(["minimal", "balanced", "frequent"] as const).map((f) => (
            <ChoiceChip
              key={f}
              selected={n.frequency === f}
              onClick={() => update({ frequency: f })}
            >
              {t(
                { minimal: "Only what matters", balanced: "Balanced", frequent: "Keep me posted" }[
                  f
                ],
              )}
            </ChoiceChip>
          ))}
        </div>
      </div>
      {CHANNELS.map(([key, label]) => (
        <SettingRow
          key={key}
          htmlFor={`ch-${key}`}
          title={t(label)}
          control={
            key === "insights" && !proactive ? (
              <UpgradeHint feature="insights.proactive" compact />
            ) : (
              <Switch
                id={`ch-${key}`}
                checked={n.channels[key]}
                onCheckedChange={(v) => update({ channels: { ...n.channels, [key]: v } })}
              />
            )
          }
        />
      ))}
      <SettingRow
        htmlFor="quiet"
        title={t("Quiet hours")}
        description={t(
          "No notifications during these hours. Approval requests wait until they end.",
        )}
        control={
          <Switch
            id="quiet"
            checked={n.quietHours.enabled}
            onCheckedChange={(enabled) => update({ quietHours: { ...n.quietHours, enabled } })}
          />
        }
      />
      {n.quietHours.enabled ? (
        <div className="grid max-w-xs grid-cols-2 gap-3 pt-4">
          <label className="grid gap-1.5 text-xs text-muted-foreground">
            {t("From")}
            <Input
              type="time"
              value={n.quietHours.start}
              onChange={(e) => update({ quietHours: { ...n.quietHours, start: e.target.value } })}
            />
          </label>
          <label className="grid gap-1.5 text-xs text-muted-foreground">
            {t("Until")}
            <Input
              type="time"
              value={n.quietHours.end}
              onChange={(e) => update({ quietHours: { ...n.quietHours, end: e.target.value } })}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}
