/**
 * Backend integration contracts.
 * Screens depend only on these interfaces. This release ships the demonstration
 * adapters in ./demo; a production adapter (Trinity backend, Supabase, Stripe,
 * provider router, execution engine…) can replace each one without touching a screen.
 * The production backend must re-check authorization and entitlements on every call.
 */
import type { TrinityAction } from "@/domain/actions";
import type { AutomationDraft } from "@/domain/automation-parser";
import type { EventType } from "@/domain/events";
import type { Order, PackId } from "@/domain/pricing";
import type { KnowledgeResult } from "@/domain/knowledge-search";
import type { ActiveContext } from "@/domain/context";
import type {
  ActionApproval,
  AppPath,
  AssistantProfile,
  Automation,
  Business,
  Calibration,
  ConnectionState,
  CustomerPreferences,
  L,
  Lang,
  License,
  MemoryCategory,
  MemoryRecord,
  Message,
  ProviderConfig,
  PulseState,
  RecoveryConfig,
  Scope,
  Tier,
  WorkspaceItem,
} from "@/domain/types";

export type Result<T = void> = { ok: true; value: T } | { ok: false; error: string };

export interface AuthService {
  /** Passwordless activation. Demo: no email is sent. */
  requestEmailLink(email: string): Promise<Result<{ simulated: true }>>;
  signIn(input: { name: string; email: string }): Promise<Result>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  removeDevice(deviceId: string): Promise<void>;
}

export interface LicenseService {
  activate(key: string): Promise<Result<License>>;
  recover(email: string): Promise<Result<{ simulated: true }>>;
  /** Demo only: switches tier without payment. Account, memory and settings are untouched. */
  changeTier(tier: Tier): Promise<License>;
}

export interface ProfileService {
  updateCustomer(patch: { name?: string; email?: string }): void;
  updateAssistant(patch: Partial<AssistantProfile>): void;
  updatePreferences(patch: Partial<CustomerPreferences>): void;
  completeOnboarding(): void;
  /** Saves quick-start answers and applies what they change (reply length, briefing time, approvals). */
  calibrate(patch: Partial<Calibration>): void;
  /** Hides one "Make Trinity more useful" suggestion. */
  dismissSuggestion(id: string): void;
}

export interface AssistantService {
  send(input: {
    text: string;
    attachments?: { name: string; size: number }[];
    onDelta: (textSoFar: string) => void;
    signal?: AbortSignal;
  }): Promise<Message | null>;
  /** Live-only server search and refresh. */
  refreshHistory?(): Promise<void>;
  searchWorkspace?(query: string, scope: string): Promise<KnowledgeResult[]>;
  startConversation(): string;
  openConversation(id: string | null): void;
  deleteConversation(id: string): void;
  rate(messageId: string, rating: "up" | "down"): void;
  correct(messageId: string, correction: string): void;
  saveCardItems(messageId: string, cardIndex: number): void;
  setPulse(state: PulseState): void;
}

export interface MemoryService {
  add(input: { category: MemoryCategory; content: string; scope: Scope }): Result<MemoryRecord>;
  edit(id: string, content: string): void;
  confirm(id: string): void;
  reject(id: string): void;
  archive(id: string, archived: boolean): void;
  remove(id: string): void;
  acceptSuggestion(id: string): Result;
  dismissSuggestion(id: string): void;
  setPaused(paused: boolean): void;
  setCategoryEnabled(category: MemoryCategory, enabled: boolean): void;
  clearCategory(category: MemoryCategory): number;
  deleteAll(): void;
  exportData(): { filename: string; content: string };
  /** Moves a memory to another workspace the customer's plan includes. */
  move(id: string, scope: Scope): Result;
  /** The customer looked at the memory and kept it. */
  review(id: string): void;
  setSensitive(id: string, sensitive: boolean): void;
}

export interface WorkspaceService {
  /** `keepConversation` is used when the customer switches from inside a conversation. */
  setContext(context: ActiveContext, options?: { keepConversation?: boolean }): Result;
  addItem(input: {
    scope: Scope;
    category: string;
    title: string;
    detail?: string;
    date?: string;
  }): WorkspaceItem;
  updateItem(
    id: string,
    patch: Partial<
      Pick<WorkspaceItem, "title" | "detail" | "date" | "status" | "progress" | "value">
    >,
  ): void;
  removeItem(id: string): void;
  moveItem(id: string, direction: -1 | 1): void;
  setCategoryHidden(key: string, hidden: boolean): void;
  addBusiness(input: Omit<Business, "id">): Result<Business>;
  updateBusiness(id: string, patch: Partial<Omit<Business, "id">>): void;
  removeBusiness(id: string): void;
}

export interface AutomationService {
  preview(prompt: string, lang: Lang): AutomationDraft;
  save(draft: AutomationDraft, scope: Scope): Result<Automation>;
  update(id: string, patch: Partial<Automation>): void;
  setEnabled(id: string, enabled: boolean): Result;
  duplicate(id: string): Result<Automation>;
  remove(id: string): void;
  /** Simulation only: reports each step without contacting any external service. */
  test(id: string, onStep: (index: number) => void): Promise<Result>;
  setExecutionStatus(id: string, status: "active" | "paused"): Result;
  retryExecution(id: string): Result;
}

export interface ApprovalService {
  request(input: Omit<ActionApproval, "id" | "status" | "createdAt">): ActionApproval;
  approve(id: string): Result;
  decline(id: string): void;
}

export interface InsightService {
  approve(id: string): Result;
  dismiss(id: string): void;
  postpone(id: string): void;
  snooze(id: string, hours: number): void;
  /** Adds the suggested action to the tasks of the suggestion's workspace. */
  toTask(id: string): Result;
  /** Returns a routine description for the builder; nothing is saved. */
  toAutomation(id: string): Result<{ prompt: string }>;
}

export type CommandDestination =
  "approvals" | "brain" | "connections" | "builder" | "today" | "workspace";
export interface CommandService {
  /**
   * Runs a smart command on the shared action lifecycle. `approved` is the customer's
   * explicit go-ahead from the preview; without it an action that needs approval waits.
   */
  run(
    id: string,
    options: { approved: boolean },
  ): Promise<Result<{ action: TrinityAction | null; open?: CommandDestination }>>;
  toggleFavorite(id: string): void;
}

export interface ExecutionService {
  approve(actionId: string): Promise<Result>;
  cancel(actionId: string): Result;
  /** Tries a failed or paused action again, within the customer's retry settings. */
  retry(actionId: string): Promise<Result>;
}

export interface CheckoutService {
  /** Creates a demonstration order. Refuses anything the customer already owns. */
  place(input: { targetTier: Tier | null; packs: PackId[]; email: string }): Result<Order>;
  /** Asks for payment verification. Demo: always reports that no payment provider is connected. */
  checkPayment(orderId: string): Promise<Result<Order>>;
  /** Demo only: applies the order as a demonstration license. Never marks a payment as verified. */
  activateDemo(orderId: string): Promise<Result<Order>>;
  cancel(orderId: string): void;
}

export interface EnhancementService {
  /** Saves a pack template as a disabled routine. Needs the pack and a plan with routines. */
  installTemplate(templateId: string): Result<Automation>;
  /** Demo only: marks a pack as owned or not, to test both states. */
  setOwned(pack: PackId, owned: boolean): void;
}

export interface RecoveryService {
  configure(patch: Partial<RecoveryConfig>): void;
}

export interface AnalyticsService {
  /** Records a product event. Only allow-listed properties are kept. */
  track(type: EventType, props?: Record<string, unknown>): void;
  clear(): void;
}

export interface IntegrationService {
  connect(id: string): Promise<Result<{ simulated: true }>>;
  disconnect(id: string): void;
  /** Demo only: shows how an expired authorization looks. */
  simulateExpiry(id: string): void;
}

export interface ProviderRouterService {
  /** Demo: walks through connection states. No credential is ever requested or stored. */
  connect(id: string): Promise<Result<{ simulated: true }>>;
  disconnect(id: string): void;
  setDemoState(id: string, state: ConnectionState): void;
  configure(patch: Partial<ProviderConfig>): void;
}

export type HealthLevel = "ok" | "attention" | "off";
export interface HealthRow {
  id: string;
  label: L;
  level: HealthLevel;
  detail: L;
  to?: AppPath;
}
export interface HealthService {
  snapshot(): HealthRow[];
}

export interface SafetyService {
  setPaused(paused: boolean): void;
  setBoundaries(
    patch: Partial<{ dailyActions: number; monthlyBudget: number; hours: "any" | "working" }>,
  ): void;
}

export interface NotificationService {
  markRead(id: string): void;
  markAllRead(): void;
  clear(): void;
}

export interface Services {
  auth: AuthService;
  license: LicenseService;
  profile: ProfileService;
  assistant: AssistantService;
  memory: MemoryService;
  workspace: WorkspaceService;
  automation: AutomationService;
  approvals: ApprovalService;
  insights: InsightService;
  integrations: IntegrationService;
  providers: ProviderRouterService;
  health: HealthService;
  safety: SafetyService;
  notifications: NotificationService;
  commands: CommandService;
  execution: ExecutionService;
  checkout: CheckoutService;
  enhancements: EnhancementService;
  recovery: RecoveryService;
  analytics: AnalyticsService;
}
