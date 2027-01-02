/**
 * TRINITY ONE — typed domain models.
 * These are the contracts the future backend must honour. The first release
 * fills them with fictional demonstration data only.
 */

export type Lang = "en" | "es";
/** Localizable text: seeded demo copy carries both languages, customer-written text is a plain string. */
export type L = string | { en: string; es: string };

export type Tier = "essential" | "pro" | "omni";
export type AutonomyMode = "copilot" | "assistant" | "autopilot";
export type Personality = "executive" | "friendly" | "coach" | "minimal" | "creative";
export type Confidence = "low" | "medium" | "high";
/** "personal" or a business id. Data never crosses scopes without explicit authorization. */
export type Scope = string;
export const PERSONAL_SCOPE: Scope = "personal";

export const PULSE_STATES = [
  "idle",
  "listening",
  "processing",
  "researching",
  "generating",
  "speaking",
  "planning",
  "executing",
  "awaiting_approval",
  "completed",
  "recovering",
  "disconnected",
  "offline",
  "error",
] as const;
export type PulseState = (typeof PULSE_STATES)[number];

export interface Customer {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  /** Always true in this release: the account is a local demonstration identity. */
  demo: true;
}

export interface AssistantTuning {
  length: number;
  formality: number;
  humor: number;
  initiative: number;
  challenge: number;
}

/** Answers from the optional quick-start calibration. Every field changes something the customer can see. */
export interface Calibration {
  status: "pending" | "skipped" | "later" | "done";
  responsibilities: string[];
  informationStyle: "brief" | "balanced" | "detailed";
  /** Local time the daily briefing is prepared, "HH:MM". */
  briefingTime: string;
  workingHours: { start: string; end: string };
  /** Routine action kinds the customer wants to approve every time, at any autonomy level. */
  neverWithoutAsking: ActionKind[];
}

export interface AssistantProfile {
  name: string;
  personality: Personality;
  tuning: AssistantTuning;
  voice: { enabled: boolean; handsFree: boolean; speed: number };
  calibration: Calibration;
}

export interface CustomerPreferences {
  language: Lang;
  appearance: "dark" | "light";
  motion: "system" | "reduced" | "full";
  /** Objective ids from src/domain/personalization.ts. */
  objectives: string[];
  /** Parts of life the customer chose; see src/domain/life.ts. */
  lifeAreas?: string[];
  /** Simple settings by default; advanced ones are shown only on request. */
  settingsLevel: "simple" | "advanced";
  autonomy: AutonomyMode;
  notifications: {
    frequency: "minimal" | "balanced" | "frequent";
    quietHours: { enabled: boolean; start: string; end: string };
    channels: { insights: boolean; approvals: boolean; routines: boolean; health: boolean };
  };
}

export interface Business {
  id: string;
  name: string;
  industry: string;
  description: string;
}

export interface Workspace {
  id: Scope;
  kind: "personal" | "business";
  name: string;
}

export type ProviderAuth = "api_credential" | "official_authorization" | "managed_usage" | "local";
export type ConnectionState =
  "not_connected" | "connecting" | "connected" | "expired" | "failed" | "limit";

export interface ProviderConnection {
  id: string;
  name: string;
  auth: ProviderAuth;
  availability: "available" | "planned";
  state: ConnectionState;
  explanation: L;
  models: string[];
}

export type TaskType = "conversation" | "research" | "writing" | "planning";

export interface ProviderConfig {
  primary: string | null;
  model: string | null;
  fallback: string | null;
  taskPreferences: Partial<Record<TaskType, string>>;
  usageLimit: number;
  spendingLimit: number;
}

export const MEMORY_CATEGORIES = [
  "identity",
  "preference",
  "relationship",
  "episodic",
  "procedural",
  "goal",
  "business",
  "feedback",
] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

/** Where a stored memory came from. "inferred" is never treated as a fact. */
export type MemoryProvenance =
  "confirmed_fact" | "user_supplied" | "authorized_source" | "inferred";

export interface MemoryRecord {
  id: string;
  category: MemoryCategory;
  content: L;
  /** confirmed = the customer stated or approved it; inferred = the assistant's unverified guess. */
  status: "confirmed" | "inferred";
  provenance: MemoryProvenance;
  /** Sensitive memories are labelled and never used in suggestions shown outside their workspace. */
  sensitive: boolean;
  /** explicit = the customer agreed to keep it; pending = waiting for their decision. */
  consent: "explicit" | "pending";
  retention: "until_deleted" | "review_yearly";
  /** When the customer last looked at and kept this memory. */
  reviewedAt: string | null;
  source: L;
  updatedAt: string;
  confidence: Confidence;
  scope: Scope;
  archived: boolean;
}

export interface MemorySuggestion {
  id: string;
  category: MemoryCategory;
  content: L;
  reason: L;
  scope: Scope;
  createdAt: string;
}

/** In-app destinations that data records may point to. */
export type AppPath =
  | "/today"
  | "/actions"
  | "/brain"
  | "/plans"
  | "/connections"
  | "/health"
  | "/privacy"
  | "/notifications"
  | "/commands"
  | "/journey"
  | "/license"
  | "/settings"
  | "/workspace/personal"
  | "/workspace/business";

export type MessageCard =
  | { kind: "action"; title: L; body: L; to: AppPath; cta: L; prompt?: string }
  | { kind: "research"; title: L; points: L[]; note: L }
  | { kind: "tasks"; title: L; items: L[]; saved: boolean; category: string }
  | { kind: "confirmation"; approvalId: string }
  | { kind: "receipt"; title: L; detail: L }
  | { kind: "followups"; options: L[] };

export interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** True for every assistant message in this release: replies are scripted, not generated by an AI model. */
  simulated: boolean;
  createdAt: string;
  cards?: MessageCard[];
  attachments?: { name: string; size: number }[];
  rating?: "up" | "down";
  correction?: string;
  /** Shown on this device only and never stored by the server, so history sync must not drop it. */
  localOnly?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  scope: Scope;
  updatedAt: string;
  messages: Message[];
}

export interface WorkspaceItem {
  id: string;
  scope: Scope;
  category: string;
  title: L;
  detail?: L;
  date?: string;
  status: "open" | "done" | "archived";
  /** 0–100, only for goals, KPIs and projects where the customer tracks progress. */
  progress?: number;
  value?: string;
  order: number;
}
export type Task = WorkspaceItem & { category: "tasks" };
export type Goal = WorkspaceItem & { category: "goals" };

export const INSIGHT_CATEGORIES = [
  "responsibility",
  "communication",
  "deadline",
  "conflict",
  "opportunity",
  "goal",
  "routine",
  "optimization",
  "unfinished",
  "integration",
  "learning",
  "security",
] as const;
export type InsightCategory = (typeof INSIGHT_CATEGORIES)[number];

export interface ProactiveInsight {
  id: string;
  scope: Scope;
  category: InsightCategory;
  urgency: "low" | "normal" | "high";
  /** Set while snoozed; the suggestion returns after this time. */
  snoozedUntil: string | null;
  noticed: L;
  why: L;
  whyNow: L;
  action: L;
  benefit: L;
  confidence: Confidence;
  approvalRequired: boolean;
  status: "new" | "approved" | "dismissed" | "postponed";
}

export interface Automation {
  id: string;
  name: string;
  prompt: string;
  scope: Scope;
  enabled: boolean;
  recurring: boolean;
  trigger: string;
  schedule: string;
  conditions: string[];
  integrations: string[];
  steps: string[];
  outputs: string[];
  permissions: string[];
  approvals: string[];
  estimatedUsage: string;
  errorHandling: string;
  lastTest?: string;
}

export type ExecutionStatus = "active" | "completed" | "scheduled" | "failed" | "paused";

export interface WorkflowExecution {
  id: string;
  automationId: string | null;
  title: L;
  detail: L;
  status: ExecutionStatus;
  at: string;
  scope: Scope;
  /** Nothing in this release runs against a real external service. */
  simulated: true;
}

export type ActionKind =
  | "draft"
  | "organize"
  | "reminder"
  | "message"
  | "purchase"
  | "transfer"
  | "access_change"
  | "irreversible";

export interface ActionApproval {
  id: string;
  kind: ActionKind;
  title: L;
  destination: L;
  shared: L;
  consequences: L;
  reversible: boolean;
  status: "pending" | "approved" | "declined";
  scope: Scope;
  createdAt: string;
}

export interface SpecialistCapability {
  id: string;
  name: L;
  description: L;
  availability: "available" | "planned";
  permissions: L[];
  skills: L[];
  minTier: Tier;
}

export type IntegrationCategory = "ai" | "productivity" | "communication" | "business" | "device";

export interface IntegrationConnection {
  id: string;
  name: string;
  category: IntegrationCategory;
  auth: L;
  permissions: L;
  capabilities: L[];
  state: "connected" | "disconnected" | "expired" | "planned";
  minTier: Tier;
  /** Stays null until a real synchronization happens. */
  lastSync: string | null;
}

export interface License {
  /** Demonstration identifier. A real one is issued by the backend after a verified payment. */
  id: string;
  tier: Tier;
  key: string;
  status: "demo" | "pending" | "active" | "expired" | "refunded" | "under_review";
  activatedAt: string;
}

export interface Entitlement {
  feature: string;
  minTier: Tier;
  label: L;
}

export interface Device {
  id: string;
  name: string;
  platform: "web" | "android" | "ios" | "desktop";
  lastActive: string;
  current: boolean;
}

export interface Notification {
  id: string;
  title: L;
  body: L;
  kind: "insight" | "approval" | "routine" | "health";
  read: boolean;
  createdAt: string;
  to: AppPath;
}

/** What the customer allows when something fails. Enforced by the backend in production. */
export interface RecoveryConfig {
  fallbackAllowed: boolean;
  retryFailed: boolean;
  maxRetries: number;
  notifyFailures: boolean;
}

export interface RecoveryEvent {
  id: string;
  /** How many times the step was tried again. */
  retries: number;
  /** The action this recovery belongs to, when it is known. */
  actionId: string | null;
  title: L;
  explanation: L;
  strategy: L;
  status: "resolved" | "needs_customer" | "monitoring";
  at: string;
  simulated: true;
}

export interface ActivityRecord {
  id: string;
  kind: "learning" | "action" | "approval" | "setting" | "memory" | "license" | "safety";
  text: L;
  at: string;
  scope: Scope;
  actor: "customer" | "assistant";
}

/** A line in the purchase history. Demonstration entries never involve a payment. */
export interface Purchase {
  id: string;
  sku: string;
  /** Amount due in minor units (cents), after any upgrade credit. */
  amount: number;
  at: string;
  demo: true;
}

export interface Feedback {
  id: string;
  messageId: string;
  rating: "up" | "down";
  correction?: string;
  at: string;
}
