import { useSyncExternalStore } from "react";
import type { TrinityAction } from "@/domain/actions";
import type { ActiveContext } from "@/domain/context";
import type { ProductEvent } from "@/domain/events";
import type { Order, PackId } from "@/domain/pricing";
import type { LearningControls } from "@/domain/memory";
import type {
  ActionApproval,
  ActivityRecord,
  AssistantProfile,
  Automation,
  Business,
  Conversation,
  Customer,
  CustomerPreferences,
  Device,
  Feedback,
  IntegrationConnection,
  License,
  MemoryRecord,
  MemorySuggestion,
  Notification,
  ProactiveInsight,
  ProviderConfig,
  ProviderConnection,
  PulseState,
  Purchase,
  RecoveryConfig,
  RecoveryEvent,
  WorkflowExecution,
  WorkspaceItem,
} from "@/domain/types";
import { createSeed } from "./seed";

export interface AppState {
  version: number;
  onboarded: boolean;
  signedIn: boolean;
  customer: Customer;
  assistant: AssistantProfile;
  preferences: CustomerPreferences;
  license: License;
  purchases: Purchase[];
  orders: Order[];
  ownedPacks: PackId[];
  /** Everything Trinity was asked to do, on one shared lifecycle. */
  actions: TrinityAction[];
  commandRecent: string[];
  commandFavorites: string[];
  dismissedSuggestions: string[];
  recovery: RecoveryConfig;
  /** Local, simulation-only product events. Never contains conversation or memory content. */
  events: ProductEvent[];
  context: ActiveContext;
  businesses: Business[];
  hiddenCategories: string[];
  providers: ProviderConnection[];
  providerConfig: ProviderConfig;
  integrations: IntegrationConnection[];
  memories: MemoryRecord[];
  memorySuggestions: MemorySuggestion[];
  learning: LearningControls;
  conversations: Conversation[];
  activeConversationId: string | null;
  items: WorkspaceItem[];
  insights: ProactiveInsight[];
  automations: Automation[];
  executions: WorkflowExecution[];
  approvals: ActionApproval[];
  notifications: Notification[];
  devices: Device[];
  recoveryEvents: RecoveryEvent[];
  activity: ActivityRecord[];
  feedback: Feedback[];
  /** Limits for autonomous work. Enforced by the backend in production. */
  boundaries: { dailyActions: number; monthlyBudget: number; hours: "any" | "working" };
  /** Emergency pause: while true, nothing may execute. */
  paused: boolean;
  pulse: PulseState;
}

/** Bump when the stored shape changes; older demo data is then replaced by a fresh seed. */
export const STATE_VERSION = 2;
export const STORAGE_KEY = "trinity-one.demo.v1";
/** Fixed timestamp for the pre-hydration state, so server and first client render agree. */
const EPOCH = "2026-01-01T09:00:00.000Z";

const initial: AppState = createSeed(EPOCH);
let state: AppState = initial;
let hydrated = false;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

let live = false;

function persist() {
  if (!hydrated || typeof window === "undefined") return;
  try {
    if (live) {
      // Account data must never reach browser storage: only interface choices are kept.
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
      const { preferences, assistant, onboarded } = state;
      const base = saved ?? createSeed(EPOCH);
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...base, preferences, assistant, onboarded }),
      );
      return;
    }
    // Only fictional demonstration data and interface preferences are ever stored here.
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be full or blocked; the app keeps working for this session.
  }
}

export function isLive(): boolean {
  return live;
}

/** Replaces the demonstration state with a signed-in account's state, for this page load only. */
export function enterLive(next: AppState): void {
  live = true;
  state = next;
  emit();
}

export function useLive(): boolean {
  return useSyncExternalStore(subscribe, isLive, () => false);
}

export function getState(): AppState {
  return state;
}

export function setState(update: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
  const patch = typeof update === "function" ? update(state) : update;
  state = { ...state, ...patch };
  persist();
  emit();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Loads saved demonstration data in the browser, or starts from a fresh seed. */
export function hydrate(): void {
  if (hydrated || typeof window === "undefined") return;
  let next = createSeed(new Date().toISOString());
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      if (parsed.version === STATE_VERSION) next = { ...next, ...parsed, pulse: "idle" };
      else if (parsed.version === 1) next = migrateV1(next, parsed);
    }
  } catch {
    // Unreadable data falls back to the seed.
  }
  state = next;
  hydrated = true;
  emit();
}

/**
 * Version 1 data keeps the account, the assistant's identity, the chosen preferences
 * and the plan. Sample records are replaced because their shape changed.
 */
function migrateV1(fresh: AppState, old: Partial<AppState>): AppState {
  return {
    ...fresh,
    onboarded: old.onboarded ?? fresh.onboarded,
    signedIn: old.signedIn ?? fresh.signedIn,
    customer: { ...fresh.customer, ...old.customer },
    assistant: { ...fresh.assistant, ...old.assistant, calibration: fresh.assistant.calibration },
    preferences: {
      ...fresh.preferences,
      ...old.preferences,
      objectives: [],
      settingsLevel: "simple",
    },
    license: {
      ...fresh.license,
      tier: old.license?.tier ?? fresh.license.tier,
      key: old.license?.key ?? fresh.license.key,
    },
    businesses: old.businesses ?? fresh.businesses,
  };
}

export function isHydrated(): boolean {
  return hydrated;
}

/** Clears every demonstration record and starts over. */
export function resetDemo(): void {
  state = createSeed(new Date().toISOString());
  persist();
  emit();
}

/** Test helper: replaces the whole state without touching storage. */
export function __setStateForTests(next: AppState): void {
  state = next;
  emit();
}

export function useApp<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    // What the server rendered. A lazily loaded page can hydrate after hydrate() has run, and
    // must still match the server markup before it switches to the saved data.
    () => selector(initial),
  );
}

export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => hydrated,
    () => false,
  );
}

let counter = 0;
/** Ids are created only inside browser event handlers, never at module scope. */
export function uid(prefix: string): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}
