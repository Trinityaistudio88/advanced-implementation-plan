import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { HOME_SCREEN_STEPS, InstallPrompt } from "@/security/InstallPrompt";
import { Wordmark } from "@/shell/AppShell";
import { LanguageToggle } from "@/shell/LanguageToggle";

const TITLE = "Add TRINITY ONE to your phone";
const DESCRIPTION = "No app store needed. Put TRINITY ONE on your home screen from your browser.";

/** The link to share. Public: a first-time visitor sees the steps before any onboarding. */
export const Route = createFileRoute("/get")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
    ],
  }),
  component: Get,
});

function Get() {
  const { t } = useI18n();
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-start gap-4 px-6 pt-safe pb-safe">
      <header className="flex items-center justify-between pt-5">
        <Wordmark className="text-base" />
        <LanguageToggle />
      </header>
      <h1 className="pt-4 text-2xl font-semibold">{t(TITLE)}</h1>
      <p className="text-muted-foreground">{t(DESCRIPTION)}</p>
      <p className="text-sm">
        {t("Bought a plan? Add the app first, then open it and enter your access key.")}
      </p>
      <InstallPrompt />
      <section className="surface grid gap-2 p-5">
        <h2 className="font-semibold">{t("iPhone")}</h2>
        <p className="text-sm text-muted-foreground">{t(HOME_SCREEN_STEPS.iphone)}</p>
      </section>
      <section className="surface grid gap-2 p-5">
        <h2 className="font-semibold">{t("Android")}</h2>
        <p className="text-sm text-muted-foreground">{t(HOME_SCREEN_STEPS.android)}</p>
      </section>
      <p className="text-sm text-muted-foreground">
        {t("Opened this from a chat or social app? Open the link in Safari or Chrome first.")}
      </p>
      <Button asChild size="lg" variant="outline" className="mb-6">
        <Link to="/">{t("Open TRINITY ONE")}</Link>
      </Button>
    </main>
  );
}
