import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ChoiceChip, PageHeader, Section, SettingRow, Surface } from "@/design-system/ui";
import { useI18n } from "@/i18n";
import { SECONDARY_NAV } from "@/navigation/nav";
import { PersonalityPicker, TuningControls } from "@/personalization/pickers";
import { services } from "@/services";
import { useApp } from "@/store/store";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — TRINITY ONE" },
      { name: "description", content: "Profile, assistant name and personality, language, appearance, voice and every other control in one place." },
      { property: "og:title", content: "Settings — TRINITY ONE" },
      { property: "og:description", content: "Profile, assistant name and personality, language, appearance, voice and every other control in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Settings,
});

function Settings() {
  const { t } = useI18n();
  const customer = useApp((s) => s.customer);
  const assistant = useApp((s) => s.assistant);
  const prefs = useApp((s) => s.preferences);
  return (
    <>
      <PageHeader eyebrow={t("Settings")} title={t("Make it yours")} />
      <div className="grid gap-x-8 lg:grid-cols-2">
        <div>
          <Section title={t("Profile")}>
            <Surface>
              <SettingRow htmlFor="st-name" title={t("Your name")} control={<Input id="st-name" className="h-11 w-44" value={customer.name} onChange={(e) => services.profile.updateCustomer({ name: e.target.value })} />} />
              <SettingRow htmlFor="st-email" title={t("Email")} control={<Input id="st-email" type="email" className="h-11 w-44" value={customer.email} onChange={(e) => services.profile.updateCustomer({ email: e.target.value })} />} />
            </Surface>
          </Section>
          <Section title={t("Assistant name")}>
            <Input aria-label={t("Assistant name")} className="h-12" maxLength={24} value={assistant.name} onChange={(e) => services.profile.updateAssistant({ name: e.target.value })} />
          </Section>
          <Section title={t("Assistant personality")}>
            <PersonalityPicker />
            <div className="mt-6">
              <TuningControls />
            </div>
          </Section>
        </div>
        <div>
          <Section title={t("Languages")}>
            <div className="flex gap-2">
              <ChoiceChip selected={prefs.language === "en"} onClick={() => services.profile.updatePreferences({ language: "en" })}>English</ChoiceChip>
              <ChoiceChip selected={prefs.language === "es"} onClick={() => services.profile.updatePreferences({ language: "es" })}>Español</ChoiceChip>
            </div>
          </Section>
          <Section title={t("Appearance")}>
            <div className="flex flex-wrap gap-2">
              <ChoiceChip selected={prefs.appearance === "dark"} onClick={() => services.profile.updatePreferences({ appearance: "dark" })}>{t("Dark")}</ChoiceChip>
              <ChoiceChip selected={prefs.appearance === "light"} onClick={() => services.profile.updatePreferences({ appearance: "light" })}>{t("Light (preview)")}</ChoiceChip>
            </div>
            <p className="mb-3 mt-6 text-sm font-medium">{t("Motion")}</p>
            <div className="flex flex-wrap gap-2">
              {(["system", "reduced", "full"] as const).map((m) => (
                <ChoiceChip key={m} selected={prefs.motion === m} onClick={() => services.profile.updatePreferences({ motion: m })}>
                  {t({ system: "Follow device", reduced: "Reduced", full: "Full" }[m])}
                </ChoiceChip>
              ))}
            </div>
          </Section>
          <Section title={t("Voice")}>
            <Surface>
              <SettingRow htmlFor="st-voice" title={t("Voice interaction")} description={t("Voice is a demonstration in this release. The microphone is never used.")} control={<Switch id="st-voice" checked={assistant.voice.enabled} onCheckedChange={(enabled) => services.profile.updateAssistant({ voice: { ...assistant.voice, enabled } })} />} />
            </Surface>
          </Section>
          <Section title={t("More settings")}>
            <ul className="grid">
              {SECONDARY_NAV.flatMap((g) => g.items).map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline text-sm transition-colors hover:text-primary">
                    <item.icon className="size-4 text-muted-foreground" aria-hidden />
                    {t(item.label)}
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </>
  );
}
