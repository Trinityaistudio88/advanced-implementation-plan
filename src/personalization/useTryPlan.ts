import { useNavigate } from "@tanstack/react-router";
import type { Tier } from "@/domain/types";
import { services } from "@/services";
import { goAfterWelcome } from "@/shell/after-welcome";
import { useLive } from "@/store/store";

/** Opens the demonstration as a client on one plan, starting with the first greeting. */
export function useTryPlan() {
  const navigate = useNavigate();
  const live = useLive();
  return async (tier: Tier) => {
    // Someone already signed in has nothing to try: take them to their app.
    if (live) return void navigate({ to: "/" });
    await services.license.changeTier(tier);
    goAfterWelcome("/hello");
    services.profile.completeOnboarding();
    void navigate({ to: "/hello" });
  };
}
