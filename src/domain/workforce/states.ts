export type MissionStatus =
  | "awaiting_clarification"
  | "awaiting_approval"
  | "queued"
  | "running"
  | "paused"
  | "verifying"
  | "correcting"
  | "completed"
  | "partially_completed"
  | "failed"
  | "cancelled"
  | "expired";

const STOP = ["paused", "cancelled", "expired", "failed", "partially_completed"] as const;

// Work already in flight may finish after a pause or resume, so every non-terminal
// executing state must be able to reach the two completion states.
const DONE = ["completed", "partially_completed"] as const;

export const TRANSITIONS: Record<MissionStatus, readonly MissionStatus[]> = {
  awaiting_clarification: ["awaiting_approval", "cancelled", "expired"],
  awaiting_approval: ["queued", "cancelled", "expired"],
  queued: ["running", "verifying", "correcting", "completed", ...STOP],
  running: ["verifying", "correcting", "completed", ...STOP],
  verifying: ["correcting", "completed", ...STOP],
  correcting: ["running", "verifying", "completed", ...STOP],
  paused: ["queued", "cancelled", "expired", "failed", ...DONE],
  completed: [],
  partially_completed: [],
  failed: [],
  cancelled: [],
  expired: [],
};

export const canTransition = (from: MissionStatus, to: MissionStatus) =>
  TRANSITIONS[from].includes(to);
export const isTerminal = (status: MissionStatus) => TRANSITIONS[status].length === 0;
/** States in which a worker may claim tasks. */
export const RUNNABLE: readonly MissionStatus[] = ["queued", "running", "verifying", "correcting"];
