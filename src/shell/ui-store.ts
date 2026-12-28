import { useSyncExternalStore } from "react";
import type { Feature } from "@/domain/entitlements";

/** Transient interface state that is never persisted. */
interface UiState {
  upgrade: { open: boolean; feature: Feature | null };
  demoPanel: boolean;
  menu: boolean;
  calibration: boolean;
  /** The smart command whose preview is open. */
  command: string | null;
}

let ui: UiState = {
  upgrade: { open: false, feature: null },
  demoPanel: false,
  menu: false,
  calibration: false,
  command: null,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<UiState>) => {
  ui = { ...ui, ...patch };
  for (const l of listeners) l();
};

/** The control that opened each surface, so focus can return to it on close. */
type Surface = "upgrade" | "demoPanel" | "menu" | "calibration" | "command";
const openers: Partial<Record<Surface, HTMLElement>> = {};
function remember(surface: Surface) {
  if (typeof document === "undefined") return;
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body) openers[surface] = el;
}
/** Sends focus back to the control that opened the surface. Returns false when it is gone. */
export function restoreFocus(surface: Surface): boolean {
  const el = openers[surface];
  delete openers[surface];
  if (!el || !el.isConnected) return false;
  el.focus();
  return true;
}

export const openUpgrade = (feature: Feature | null = null) => {
  if (!ui.upgrade.open) remember("upgrade");
  set({ upgrade: { open: true, feature } });
};
export const closeUpgrade = () => set({ upgrade: { open: false, feature: ui.upgrade.feature } });
export const setDemoPanel = (open: boolean) => {
  if (open && !ui.demoPanel) remember("demoPanel");
  set({ demoPanel: open });
};
export const setMenu = (open: boolean) => {
  if (open && !ui.menu) remember("menu");
  set({ menu: open });
};

export const setCalibration = (open: boolean) => {
  if (open && !ui.calibration) remember("calibration");
  set({ calibration: open });
};
export const openCommand = (id: string) => {
  if (!ui.command) remember("command");
  set({ command: id });
};
export const closeCommand = () => set({ command: null });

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
