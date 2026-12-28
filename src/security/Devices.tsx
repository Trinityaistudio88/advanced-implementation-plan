import { Laptop, Monitor, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pill } from "@/design-system/ui";
import { formatRelative, useI18n } from "@/i18n";
import { services } from "@/services";
import { useApp } from "@/store/store";

const ICON = { web: Monitor, desktop: Laptop, android: Smartphone, ios: Smartphone } as const;

/** Sessions and devices signed in to the account. Sample entries apart from this browser. */
export function Devices() {
  const { t, lang } = useI18n();
  const devices = useApp((s) => s.devices);
  return (
    <ul className="grid">
      {devices.map((d) => {
        const Icon = ICON[d.platform];
        return (
          <li
            key={d.id}
            className="grid min-h-16 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline py-3 last:border-b-0"
          >
            <Icon className="size-5 text-muted-foreground" aria-hidden />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{t(d.name)}</p>
              <p className="text-xs text-muted-foreground">
                {d.current
                  ? t("Active now")
                  : t("Last active {when}", { when: formatRelative(d.lastActive, lang) })}
              </p>
            </div>
            {d.current ? (
              <Pill tone="success">{t("This device")}</Pill>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void services.auth.removeDevice(d.id)}
              >
                {t("Sign out")}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
