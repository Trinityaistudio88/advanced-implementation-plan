import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ChoiceChip } from "@/design-system/ui";
import { TIER_ORDER } from "@/domain/entitlements";
import { PULSE_STATES } from "@/domain/types";
import { useI18n } from "@/i18n";
import { TIER_NAME } from "@/licensing/Gate";
import { PULSE_LABELS } from "@/pulse/states";
import { services } from "@/services";
import { resetDemo, setState, useApp } from "@/store/store";
import { restoreFocus, setDemoPanel, useUi } from "./ui-store";

/** Testing controls for the demonstration environment. */
export function DemoPanel() {
  const { t } = useI18n();
  const open = useUi((s) => s.demoPanel);
  const tier = useApp((s) => s.license.tier);
  const pulse = useApp((s) => s.pulse);
  const lang = useApp((s) => s.preferences.language);
  const packOwned = useApp((s) => s.ownedPacks.includes("quickstart"));
  const events = useApp((s) => s.events.length);
  const navigate = useNavigate();

  return (
    <Sheet open={open} onOpenChange={setDemoPanel}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto sm:max-w-md"
        onCloseAutoFocus={(e) => {
          if (restoreFocus("demoPanel")) e.preventDefault();
        }}
      >
        <SheetHeader className="text-left">
          <SheetTitle className="font-display text-2xl">{t("Demonstration controls")}</SheetTitle>
          <SheetDescription>
            {t(
              "This release is a frontend demonstration. Replies, connections, runs and recoveries are simulated, and no payment, credential or personal data leaves this browser.",
            )}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-8 grid gap-8 px-4 pb-8">
          <div>
            <p className="eyebrow mb-3">{t("License tier")}</p>
            <div className="flex flex-wrap gap-2">
              {TIER_ORDER.map((x) => (
                <ChoiceChip
                  key={x}
                  selected={tier === x}
                  onClick={() =>
                    void services.license
                      .changeTier(x)
                      .then(() => toast(t("Demonstration tier: {tier}", { tier: TIER_NAME[x] })))
                  }
                >
                  {TIER_NAME[x]}
                </ChoiceChip>
              ))}
            </div>
          </div>
          <div>
            <p className="eyebrow mb-3">{t("QuickStart pack")}</p>
            <div className="flex flex-wrap gap-2">
              <ChoiceChip
                selected={!packOwned}
                onClick={() => services.enhancements.setOwned("quickstart", false)}
              >
                {t("Not owned")}
              </ChoiceChip>
              <ChoiceChip
                selected={packOwned}
                onClick={() => services.enhancements.setOwned("quickstart", true)}
              >
                {t("Owned")}
              </ChoiceChip>
            </div>
          </div>
          <div>
            <p className="eyebrow mb-3">{t("Pulse state")}</p>
            <div className="flex flex-wrap gap-2">
              {PULSE_STATES.map((x) => (
                <ChoiceChip
                  key={x}
                  selected={pulse === x}
                  onClick={() => services.assistant.setPulse(x)}
                >
                  {t(PULSE_LABELS[x])}
                </ChoiceChip>
              ))}
            </div>
          </div>
          <div>
            <p className="eyebrow mb-3">{t("Language")}</p>
            <div className="flex gap-2">
              <ChoiceChip
                selected={lang === "en"}
                onClick={() => services.profile.updatePreferences({ language: "en" })}
              >
                English
              </ChoiceChip>
              <ChoiceChip
                selected={lang === "es"}
                onClick={() => services.profile.updatePreferences({ language: "es" })}
              >
                Español
              </ChoiceChip>
            </div>
          </div>
          <div>
            <p className="eyebrow mb-2">{t("Product events")}</p>
            <p className="text-sm text-muted-foreground">
              {t(
                "{n} simulation events recorded in this browser. They never include conversations or memories.",
                { n: events },
              )}
            </p>
            <Button
              variant="ghost"
              size="sm"
              className="-ml-3 mt-1"
              disabled={events === 0}
              onClick={() => services.analytics.clear()}
            >
              {t("Clear events")}
            </Button>
          </div>
          <div className="grid gap-2">
            <p className="eyebrow mb-1">{t("Start over")}</p>
            <Button
              variant="outline"
              onClick={() => {
                setState({ onboarded: false });
                setDemoPanel(false);
                void navigate({ to: "/welcome" });
              }}
            >
              {t("Replay onboarding")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                resetDemo();
                setDemoPanel(false);
                toast(t("Demonstration data reset"));
                void navigate({ to: "/welcome" });
              }}
            >
              {t("Reset all demonstration data")}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
