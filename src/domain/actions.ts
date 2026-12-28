import type { L, Scope } from "./types";

/** One lifecycle for everything Trinity does, whatever feature started it. */
export const ACTION_STATES = [
  "draft",
  "proposed",
  "awaiting_approval",
  "approved",
  "queued",
  "running",
  "verification_pending",
  "completed_verified",
  "failed",
  "recovery_pending",
  "paused",
  "cancelled",
] as const;
export type ActionState = (typeof ACTION_STATES)[number];

export const ACTION_STATE_LABEL: Record<ActionState, string> = {
  draft: "Draft",
  proposed: "Proposed",
  awaiting_approval: "Awaiting approval",
  approved: "Approved",
  queued: "Queued",
  running: "Running",
  verification_pending: "Verification pending",
  completed_verified: "Completed and verified",
  failed: "Failed",
  recovery_pending: "Recovery pending",
  paused: "Paused",
  cancelled: "Cancelled",
};

const NEXT: Record<ActionState, readonly ActionState[]> = {
  draft: ["proposed", "cancelled"],
  proposed: ["awaiting_approval", "approved", "cancelled"],
  awaiting_approval: ["approved", "cancelled", "paused"],
  approved: ["queued", "paused", "cancelled"],
  queued: ["running", "paused", "cancelled"],
  running: ["verification_pending", "failed", "paused"],
  verification_pending: ["completed_verified", "failed"],
  completed_verified: [],
  failed: ["recovery_pending", "cancelled"],
  recovery_pending: ["queued", "cancelled"],
  paused: ["queued", "cancelled"],
  cancelled: [],
};

export interface TrinityAction {
  id: string;
  /** The smart command that started it, when there is one. */
  commandId: string | null;
  scope: Scope;
  capability: string;
  title: string;
  intent: string;
  input: string;
  permissions: string[];
  approvalRequired: boolean;
  status: ActionState;
  /** What proves the result. Required before an action may be shown as completed. */
  evidence: L | null;
  error: L | null;
  recovery: L | null;
  history: { status: ActionState; at: string }[];
  createdAt: string;
  updatedAt: string;
  /** Nothing in this release acts outside the app. */
  simulated: true;
}

export function canTransition(from: ActionState, to: ActionState): boolean {
  return NEXT[from].includes(to);
}

export function isFinal(status: ActionState): boolean {
  return NEXT[status].length === 0;
}

/**
 * Moves an action to a new state. Returns null when the move is not allowed,
 * including any attempt to mark an action completed without evidence.
 */
export function transition(
  action: TrinityAction,
  to: ActionState,
  now: string,
  patch: Partial<Pick<TrinityAction, "evidence" | "error" | "recovery">> = {},
): TrinityAction | null {
  if (!canTransition(action.status, to)) return null;
  const next = {
    ...action,
    ...patch,
    status: to,
    updatedAt: now,
    history: [...action.history, { status: to, at: now }],
  };
  if (to === "completed_verified" && !next.evidence) return null;
  return next;
}

/** The states a healthy run passes through, in order. */
export function happyPath(approvalRequired: boolean): ActionState[] {
  return [
    "draft",
    "proposed",
    ...(approvalRequired ? (["awaiting_approval"] as const) : []),
    "approved",
    "queued",
    "running",
    "verification_pending",
    "completed_verified",
  ];
}

export type ActionTone = "neutral" | "primary" | "success" | "warning" | "danger";
export function actionTone(status: ActionState): ActionTone {
  if (status === "completed_verified") return "success";
  if (status === "failed") return "danger";
  if (status === "awaiting_approval" || status === "paused" || status === "recovery_pending")
    return "warning";
  if (status === "cancelled" || status === "draft") return "neutral";
  return "primary";
}
