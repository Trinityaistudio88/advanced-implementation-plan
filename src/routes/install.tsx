import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, Pill, Section } from "@/design-system/ui";
import { useI18n } from "@/i18n";
import { Devices } from "@/security/Devices";

export const Route = createFileRoute("/install")({
  head: () => ({
    meta: [
      { title: "Install & devices — TRINITY ONE" },
      { name: "description", content: "How to use TRINITY ONE on the web, on your home screen and, later, as a native Android or iPhone app." },
      { property: "og:title", content: "Install & devices — TRINITY ONE" },
      { property: "og:description", content: "How to use TRINITY ONE on the web, on your home screen and, later, as a native Android or iPhone app." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Install,
});

const OPTIONS: [string, string, "Available" | "Planned"][] = [
  ["Web access", "Open TRINITY ONE in any modern browser. Nothing to install.", "Available"],
  ["Add to home screen", "In your browser menu choose “Add to Home Screen” or “Install app” to launch it from an icon. It still needs an internet connection.", "Available"],
  ["Android app", "A signed native app is planned. It will never ask you to turn off Play Protect or bypass device security.", "Planned"],
  ["iPhone app", "Planned through Apple's official distribution only. Installing outside it is not promised.", "Planned"],
];

function Install() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader eyebrow={t("Install & devices")} title={t("Use it everywhere")} description={t("Capabilities are described as available only once they are built and verified on that kind of device.")} />
      <Section>
        <ul className="grid gap-3 sm:grid-cols-2">
          {OPTIONS.map(([name, description, status]) => (
            <li key={name} className="surface p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold">{t(name)}</h2>
                <Pill tone={status === "Available" ? "success" : "neutral"}>{t(status)}</Pill>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(description)}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t("Devices")} description={t("Sample devices, apart from this browser.")}>
        <Devices />
      </Section>
    </>
  );
}
