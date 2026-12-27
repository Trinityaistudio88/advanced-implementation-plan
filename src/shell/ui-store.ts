import { useSyncExternalStore } from "react";
import type { Feature } from "@/domain/entitlements";

/** Transient interface state that is never persisted. */
interface UiState {
  upgrade: { open: boolean; feature: Feature | null };
  demoPanel: boolean;
  menu: boolean;
}

let ui: UiState = { upgrade: { open: false, feature: null }, demoPanel: false, menu: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<UiState>) => {
  ui = { ...ui, ...patch };
  for (const l of listeners) l();
};

export const openUpgrade = (feature: Feature | null = null) => set({ upgrade: { open: true, feature } });
export const closeUpgrade = () => set({ upgrade: { open: false, feature: ui.upgrade.feature } });
export const setDemoPanel = (open: boolean) => set({ demoPanel: open });
export const setMenu = (open: boolean) => set({ menu: open });

export function useUi<T>(selector: (s: UiState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => selector(ui),
    () => selector(ui),
  );
}
