import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { UpgradeDialog } from "@/licensing/UpgradeDialog";
import { hydrate, useApp, useHydrated } from "@/store/store";
import { AppShell, Wordmark } from "./AppShell";
import { DemoPanel } from "./DemoPanel";

/**
 * Wraps every route. Loads the saved demonstration data in the browser, applies
 * language, theme and motion preferences, and sends new customers to onboarding.
 */
export function AppRoot({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  const onboarded = useApp((s) => s.onboarded);
  const language = useApp((s) => s.preferences.language);
  const appearance = useApp((s) => s.preferences.appearance);
  const motion = useApp((s) => s.preferences.motion);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const inOnboarding = pathname.startsWith("/welcome");

  useEffect(() => {
    hydrate();
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const root = document.documentElement;
    root.lang = language;
    root.classList.toggle("dark", appearance === "dark");
    if (motion === "reduced") root.dataset["motion"] = "reduced";
    else delete root.dataset["motion"];
  }, [hydrated, language, appearance, motion]);

  useEffect(() => {
    if (!hydrated) return;
    if (!onboarded && !inOnboarding) void navigate({ to: "/welcome", replace: true });
    if (onboarded && inOnboarding) void navigate({ to: "/", replace: true });
  }, [hydrated, onboarded, inOnboarding, navigate]);

  const waiting = !hydrated || (!onboarded && !inOnboarding) || (onboarded && inOnboarding);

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
        <AppShell>{children}</AppShell>
      )}
      <UpgradeDialog />
      <DemoPanel />
    </>
  );
}
