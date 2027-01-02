import { useEffect, useState } from "react";
import type { SetupInput } from "@/domain/setup";
import { useApp, useLive } from "@/store/store";

export function useSetup(): SetupInput {
  const live = useLive();
  const name = useApp((s) => s.customer.name);
  const areas = useApp((s) => s.preferences.lifeAreas?.length ?? 0);
  const ai = useApp((s) => s.providers.some((p) => p.state === "connected"));
  const apps = useApp((s) => s.integrations.some((i) => i.state === "connected"));
  // Only the browser knows whether the app was opened from the home screen.
  const [installed, setInstalled] = useState(false);
  useEffect(() => setInstalled(window.matchMedia("(display-mode: standalone)").matches), []);
  // A signed-in account keeps its AI and app connections on the server, not in this store.
  return { name, areas, ai: live ? null : ai, apps: live ? null : apps, installed };
}
