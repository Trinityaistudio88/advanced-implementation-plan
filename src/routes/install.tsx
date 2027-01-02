import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { PageHeader, Pill, Section } from "@/design-system/ui";
import { useI18n } from "@/i18n";
import { Devices } from "@/security/Devices";
import { HOME_SCREEN_STEPS, InstallPrompt } from "@/security/InstallPrompt";
import { DeviceReadiness } from "@/security/DeviceReadiness";
import { LiveSessions } from "@/integrations/LiveSessions";
import { useLive } from "@/store/store";

export const Route = createFileRoute("/install")({
  head: () => ({
    meta: [
      { title: "Install & devices — TRINITY ONE" },
      {
        name: "description",
        content:
          "How to use TRINITY ONE on Android, iPhone and the web, what each option needs, and how updates stay secure.",
      },
      { property: "og:title", content: "Install & devices — TRINITY ONE" },
      { property: "og:description", content: "Using TRINITY ONE on Android, iPhone and the web." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Install,
});

type Status = "Available" | "Planned";
const PLATFORMS: { name: string; options: [string, string, Status][] }[] = [
  {
    name: "Android",
    options: [
      ["Add to home screen", HOME_SCREEN_STEPS.android, "Available"],
      [
        "Signed Android app",
        "Planned for official distribution. It will be signed by Trinity and updated through the same official channel.",
        "Planned",
      ],
    ],
  },
  {
    name: "iPhone",
    options: [
      ["Add to home screen", HOME_SCREEN_STEPS.iphone, "Available"],
      [
        "iPhone app",
        "Planned through Apple's official distribution only. iPhones do not accept apps installed from outside it, and we do not promise otherwise.",
        "Planned",
      ],
    ],
  },
  {
    name: "Windows and macOS",
    options: [
      [
        "Install the web app",
        "Use your browser’s install menu if offered. The installed web app supports the command center with Ctrl or Command + K. A native graphical desktop app is not yet certified.",
        "Available",
      ],
    ],
  },
  {
    name: "Web",
    options: [
      ["Web access", "Open TRINITY ONE in any modern browser. Nothing to install.", "Available"],
    ],
  },
];

const SAFETY = [
  "Trinity never asks you to turn off Play Protect or any other device protection.",
  "Updates arrive only through the browser or the official app store, never through a link in a message.",
  "The app contains no license or personal data. Your plan follows your account after you sign in.",
];

function Install() {
  const { t } = useI18n();
  const live = useLive();
  return (
    <>
      <PageHeader
        eyebrow={t("Install & devices")}
        title={t("Use it everywhere")}
        description={t(
          "Capabilities are described as available only once they are built and verified on that kind of device.",
        )}
      />
      <InstallPrompt />
      {PLATFORMS.map((platform) => (
        <Section key={platform.name} title={t(platform.name)}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {platform.options.map(([name, description, status]) => (
              <li key={name} className="surface p-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold">{t(name)}</h3>
                  <Pill tone={status === "Available" ? "success" : "neutral"}>{t(status)}</Pill>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {t(description)}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      ))}
      <Section title={t("Graphical desktop qualification")}>
        <p className="text-sm text-muted-foreground">
          {t(
            "The native desktop candidate adds a floating window, tray controls and an optional global shortcut. It is not a signed customer installer. Use the browser for voice, connections and exports.",
          )}
        </p>
        <a
          className="text-sm underline"
          href="https://github.com/Trinityaistudio88/advanced-implementation-plan/actions/workflows/native-desktop.yml"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("View graphical desktop qualification")}
        </a>
      </Section>
      <Section title={t("Desktop companion")}>
        <p className="text-sm text-muted-foreground">
          {t(
            "Desktop qualification builds are unsigned and for authorized testers only. They require physical-device certification before customer distribution.",
          )}
        </p>
        <a
          className="text-sm underline"
          href="https://github.com/Trinityaistudio88/advanced-implementation-plan/actions/workflows/desktop-companion.yml"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("View desktop qualification builds")}
        </a>
      </Section>
      <Section title={t("Staying safe")}>
        <ul className="grid gap-2">
          {SAFETY.map((line) => (
            <li
              key={line}
              className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground"
            >
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary-text" aria-hidden />
              {t(line)}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-muted-foreground">
          {live
            ? t("Web app. Native device control and physical-device certification are pending.")
            : t("Version: web demonstration, release 2.")}
        </p>
      </Section>
      <Section
        title={t("Devices")}
        description={
          live
            ? t("Manage your actual signed-in sessions.")
            : t("Sample devices, apart from this browser.")
        }
        action={
          <Link
            to="/license"
            className="inline-flex min-h-6 items-center text-sm text-primary-text"
          >
            {t("License center")}
          </Link>
        }
      >
        {live ? <LiveSessions /> : <Devices />}
        <DeviceReadiness />
      </Section>
    </>
  );
}
