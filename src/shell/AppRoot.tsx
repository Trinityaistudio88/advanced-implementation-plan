import { takeAfterWelcome } from "./after-welcome";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { CommandPreview } from "@/commands/CommandPreview";
import { UpgradeDialog } from "@/licensing/UpgradeDialog";
import { CalibrationSheet } from "@/personalization/Calibration";
import { connectLive } from "@/integrations/live/adapter";
import { useI18n } from "@/i18n";
import { hydrate, useApp, useHydrated, useLive } from "@/store/store";
import { AppShell, Wordmark } from "./AppShell";
import { DemoPanel } from "./DemoPanel";

/**
 * Wraps every route. Loads the saved demonstration data in the browser, applies
 * language, theme and motion preferences, and sends new customers to onboarding.
 */
export function AppRoot({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  const live = useLive();
  // Onboarding redirects wait for this, so a signed-in customer keeps the page they opened.
  const [sessionChecked, setSessionChecked] = useState(false);
  const { t } = useI18n();
  const onboarded = useApp((s) => s.onboarded);
  const language = useApp((s) => s.preferences.language);
  const appearance = useApp((s) => s.preferences.appearance);
  const motion = useApp((s) => s.preferences.motion);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const inOnboarding = pathname.startsWith("/welcome");
  // The install, sales and first-greeting pages stand alone: no onboarding redirect and no app frame.
  const standalonePage = ["/get", "/offer", "/hello", "/admin"].includes(pathname);

  useEffect(() => {
    hydrate();
    void connectLive().finally(() => setSessionChecked(true));
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const root = document.documentElement;
    root.lang = language;
    const dark = appearance === "dark";
    if (root.classList.contains("dark") !== dark) {
      // Switch colors at once instead of fading through the previous theme.
      root.classList.add("theme-switching");
      root.classList.toggle("dark", dark);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => root.classList.remove("theme-switching")),
      );
    }
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", dark ? "#000000" : "#f4f3ef");
    // "system" leaves the decision to the device; an explicit choice overrides it either way.
    if (motion === "system") delete root.dataset["motion"];
    else root.dataset["motion"] = motion;
  }, [hydrated, language, appearance, motion]);

  useEffect(() => {
    if (!hydrated || !sessionChecked || standalonePage) return;
    if (!onboarded && !inOnboarding) void navigate({ to: "/welcome", replace: true });
    if (onboarded && inOnboarding) void navigate({ to: takeAfterWelcome(), replace: true });
  }, [hydrated, sessionChecked, onboarded, inOnboarding, standalonePage, navigate]);

  // A signed-in customer already bought: the price pages and the sample add-on shop belong to the demonstration.
  const pricePage = live && ["/plans", "/checkout", "/enhancements/quickstart"].includes(pathname);
  useEffect(() => {
    if (pricePage) void navigate({ to: "/license", replace: true });
  }, [pricePage, navigate]);

  const waiting = !hydrated || (!onboarded && !inOnboarding) || (onboarded && inOnboarding);

  if (standalonePage) return <>{children}</>;

  return (
    <>
      {/* The route outlet is always rendered; only its frame changes. */}
      {waiting ? (
        <div className="flex min-h-dvh items-center justify-center">
          <Wordmark className="text-2xl" />
          <div hidden>{children}</div>
        </div>
      ) : inOnboarding ? (
        children
      ) : (
        <AppShell>
          {live ? (
            <p role="status" className="surface mb-4 px-4 py-2 text-xs text-muted-foreground">
              {t(
                "Signed in to your server. Connected features confirm changes with the server; unavailable features remain limited.",
              )}
            </p>
          ) : null}
          {children}
        </AppShell>
      )}
      <UpgradeDialog />
      <CommandPreview />
      <CalibrationSheet />
      {live ? null : <DemoPanel />}
    </>
  );
}
