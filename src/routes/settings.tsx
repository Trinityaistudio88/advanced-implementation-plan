import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ChoiceChip, PageHeader, Section, SettingRow, Surface } from "@/design-system/ui";
import type { AppPath } from "@/domain/types";
import { useI18n } from "@/i18n";
import { STATE_LABEL } from "@/integrations/ProviderCards";
import { TIER_NAME } from "@/licensing/Gate";
import { PersonalityPicker, TuningControls } from "@/personalization/pickers";
import { services } from "@/services";
import { setCalibration } from "@/shell/ui-store";
import { useApp } from "@/store/store";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — TRINITY ONE" },
      {
        name: "description",
        content:
          "Eight simple settings for your assistant, voice, language, AI connection, notifications, memory, privacy and plan. Advanced options stay out of the way until you ask for them.",
      },
      { property: "og:title", content: "Settings — TRINITY ONE" },
      {
        property: "og:description",
        content: "Simple settings first. Advanced options only when you ask.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Settings,
});

function Row({ to, title, value }: { to: AppPath | "/activity"; title: string; value?: string }) {
  return (
    <Link
      to={to}
      className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-hairline text-sm transition-colors last:border-b-0 hover:text-primary-text"
    >
      <span className="font-medium">{title}</span>
      <span className="truncate text-muted-foreground">{value}</span>
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
    </Link>
  );
}

const ADVANCED: [AppPath | "/activity", string, string][] = [
  ["/connections", "Model preferences", "Which AI provider and model handle each kind of task."],
  [
    "/health",
    "Approved fallback providers",
    "What may be used if your main provider is unavailable.",
  ],
  ["/health", "Usage limits", "Usage and spending limits, and retry behavior."],
  ["/privacy", "Automation permissions", "Autonomy mode, boundaries and the emergency pause."],
  [
    "/workspace/business",
    "Workspace-specific preferences",
    "Business workspaces and what each one shows.",
  ],
  ["/brain", "Memory controls", "Learning switches, export and deletion."],
  ["/connections", "Integration permissions", "What each connection may read or do."],
  ["/activity", "Activity history", "Everything you and your assistant did."],
  ["/health", "System diagnostics", "Connections, routines, recovery and synchronization."],
];

function Settings() {
  const { t } = useI18n();
  const customer = useApp((s) => s.customer);
  const assistant = useApp((s) => s.assistant);
  const prefs = useApp((s) => s.preferences);
  const tier = useApp((s) => s.license.tier);
  const provider = useApp((s) => s.providers.find((p) => p.id === s.providerConfig.primary));
  const memories = useApp((s) => s.memories.filter((m) => !m.archived).length);
  const advanced = prefs.settingsLevel === "advanced";
  const frequency = {
    minimal: "Only what matters",
    balanced: "Balanced",
    frequent: "Keep me posted",
  }[prefs.notifications.frequency];
  const autonomy = { copilot: "COPILOT", assistant: "ASSISTANT", autopilot: "AUTOPILOT" }[
    prefs.autonomy
  ];

  return (
    <>
      <PageHeader eyebrow={t("Settings")} title={t("Make it yours")} />
      <div className="grid gap-x-8 lg:grid-cols-2">
        <div>
          <Section title={t("My assistant")}>
            <Surface className="mb-4">
              <SettingRow
                htmlFor="st-assistant"
                title={t("Assistant name")}
                control={
                  <Input
                    id="st-assistant"
                    className="h-11 w-44"
                    maxLength={24}
                    value={assistant.name}
                    onChange={(e) => services.profile.updateAssistant({ name: e.target.value })}
                  />
                }
              />
              <SettingRow
                htmlFor="st-name"
                title={t("Your name")}
                control={
                  <Input
                    id="st-name"
                    className="h-11 w-44"
                    value={customer.name}
                    onChange={(e) => services.profile.updateCustomer({ name: e.target.value })}
                  />
                }
              />
            </Surface>
            <PersonalityPicker />
            <Button variant="secondary" className="mt-4" onClick={() => setCalibration(true)}>
              {assistant.calibration.status === "done"
                ? t("Update quick-start answers")
                : t("Answer seven quick questions")}
            </Button>
          </Section>
          <Section title={t("My voice")}>
            <Surface>
              <SettingRow
                htmlFor="st-voice"
                title={t("Voice interaction")}
                description={t(
                  "Voice is a demonstration in this release. The microphone is never used.",
                )}
                control={
                  <Switch
                    id="st-voice"
                    checked={assistant.voice.enabled}
                    onCheckedChange={(enabled) =>
                      services.profile.updateAssistant({ voice: { ...assistant.voice, enabled } })
                    }
                  />
                }
              />
            </Surface>
          </Section>
          <Section title={t("My language")}>
            <div className="flex gap-2">
              <ChoiceChip
                selected={prefs.language === "en"}
                onClick={() => services.profile.updatePreferences({ language: "en" })}
              >
                English
              </ChoiceChip>
              <ChoiceChip
                selected={prefs.language === "es"}
                onClick={() => services.profile.updatePreferences({ language: "es" })}
              >
                Español
              </ChoiceChip>
            </div>
            <p className="mb-3 mt-6 text-sm font-medium">{t("Appearance")}</p>
            <div className="flex flex-wrap gap-2">
              <ChoiceChip
                selected={prefs.appearance === "dark"}
                onClick={() => services.profile.updatePreferences({ appearance: "dark" })}
              >
                {t("Dark")}
              </ChoiceChip>
              <ChoiceChip
                selected={prefs.appearance === "light"}
                onClick={() => services.profile.updatePreferences({ appearance: "light" })}
              >
                {t("Light")}
              </ChoiceChip>
            </div>
          </Section>
        </div>

        <div>
          <Section title={t("Everything else")}>
            <Row
              to="/connections"
              title={t("My AI connection")}
              value={
                provider
                  ? `${provider.name} · ${t(STATE_LABEL[provider.state])}`
                  : t("Not connected")
              }
            />
            <Row to="/notifications" title={t("My notifications")} value={t(frequency)} />
            <Row to="/brain" title={t("My memory")} value={t("{n} memories", { n: memories })} />
            <Row to="/privacy" title={t("My privacy")} value={t(autonomy)} />
            <Row to="/license" title={t("My plan")} value={TIER_NAME[tier]} />
          </Section>

          <Section title={t("Advanced settings")} description={t("Most people never need these.")}>
            <Surface>
              <SettingRow
                htmlFor="st-advanced"
                title={t("Show advanced settings")}
                control={
                  <Switch
                    id="st-advanced"
                    checked={advanced}
                    onCheckedChange={(v) =>
                      services.profile.updatePreferences({
                        settingsLevel: v ? "advanced" : "simple",
                      })
                    }
                  />
                }
              />
            </Surface>
            {advanced ? (
              <div className="mt-6 grid gap-8">
                <ul className="grid">
                  {ADVANCED.map(([to, title, description]) => (
                    <li key={title}>
                      <Link
                        to={to}
                        className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline py-2 transition-colors hover:text-primary-text"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">{t(title)}</span>
                          <span className="block text-xs text-muted-foreground">
                            {t(description)}
                          </span>
                        </span>
                        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
                <div>
                  <p className="mb-4 text-sm font-medium">{t("Fine-tune")}</p>
                  <TuningControls />
                </div>
                <div>
                  <p className="mb-3 text-sm font-medium">{t("Motion")}</p>
                  <div className="flex flex-wrap gap-2">
                    {(["system", "reduced", "full"] as const).map((m) => (
                      <ChoiceChip
                        key={m}
                        selected={prefs.motion === m}
                        onClick={() => services.profile.updatePreferences({ motion: m })}
                      >
                        {t({ system: "Follow device", reduced: "Reduced", full: "Full" }[m])}
                      </ChoiceChip>
                    ))}
                  </div>
                </div>
                <Surface>
                  <SettingRow
                    htmlFor="st-email"
                    title={t("Email")}
                    control={
                      <Input
                        id="st-email"
                        type="email"
                        className="h-11 w-52"
                        value={customer.email}
                        onChange={(e) => services.profile.updateCustomer({ email: e.target.value })}
                      />
                    }
                  />
                </Surface>
              </div>
            ) : null}
          </Section>
        </div>
      </div>
    </>
  );
}
