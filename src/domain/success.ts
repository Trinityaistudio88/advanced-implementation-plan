/** What is wrong, what to do about it, and what a new owner has left to set up.
 * Pure: the server gathers the facts, the screen only shows the result. */
export interface Facts {
  tier: string | null;
  paused: boolean;
  models: number;
  memories: number;
  automations: number;
  connections: { name: string; status: string }[];
  stoppedWorkers: string[];
  stuckRuns: number;
  suspended: number;
  uncertainActions: number;
  pendingApprovals: number;
  actionsStopped: boolean;
  requestsToday: number;
  dailyLimit: number | null;
  devicesWithAlerts: number;
}

export interface Problem {
  code: string;
  /** "blocking" stops work from happening at all. */
  severity: "blocking" | "attention";
  /** Who can clear it. */
  owner: "you" | "operator";
  problem: string;
  fix: string;
  detail?: string | undefined;
}

export function diagnose(f: Facts): Problem[] {
  const found: Problem[] = [];
  const add = (
    when: boolean,
    code: string,
    severity: Problem["severity"],
    owner: Problem["owner"],
    problem: string,
    fix: string,
    detail?: string,
  ) => {
    if (when) found.push({ code, severity, owner, problem, fix, detail });
  };
  add(
    !f.tier,
    "no_license",
    "blocking",
    "you",
    "There is no active license on this account.",
    "Open Plan & license. If you already paid, sign in with the email used to pay.",
  );
  add(
    f.paused,
    "paused",
    "blocking",
    "you",
    "The workspace is paused.",
    "Choose Resume workspace when you want work to continue.",
  );
  add(
    f.models === 0,
    "no_model",
    "blocking",
    "you",
    "No AI model is available.",
    "Connect your own OpenAI, Anthropic or Google key under provider connections.",
  );
  add(
    f.dailyLimit !== null && f.requestsToday >= f.dailyLimit,
    "daily_limit",
    "blocking",
    "you",
    "Today's AI request limit is used up.",
    "It resets at midnight UTC.",
  );
  add(
    f.stoppedWorkers.length > 0,
    "worker_stopped",
    "blocking",
    "operator",
    "A background service has stopped.",
    "The operator needs to restart it. Your queued work is kept.",
    f.stoppedWorkers.join(", "),
  );
  add(
    f.stuckRuns > 0 && f.stoppedWorkers.length === 0,
    "stuck_runs",
    "attention",
    "operator",
    "Some due work has not been picked up.",
    "The operator should check the scheduler's log.",
  );
  const broken = f.connections.filter((c) => c.status === "error").map((c) => c.name);
  add(
    broken.length > 0,
    "connection_failed",
    "attention",
    "you",
    "A connected app stopped working.",
    "Under Connected apps, choose Refresh. If it still fails, disconnect it and connect it again.",
    broken.join(", "),
  );
  add(
    f.uncertainActions > 0,
    "outcome_unknown",
    "attention",
    "you",
    "An action may or may not have happened.",
    "Check the other app, then record what you found. It is never retried on its own.",
  );
  add(
    f.suspended > 0,
    "automation_suspended",
    "attention",
    "you",
    "An automation was suspended after repeated failures.",
    "Open it, read the failed run, fix the cause and resume it.",
  );
  add(
    f.actionsStopped,
    "actions_stopped",
    "attention",
    "you",
    "All actions are stopped by the emergency stop.",
    "Release the stop when you want actions to run again.",
  );
  add(
    f.pendingApprovals > 0,
    "waiting_for_you",
    "attention",
    "you",
    "Work is waiting for your approval.",
    "Open the approvals list and decide.",
  );
  return found;
}

export function onboarding(f: Facts) {
  return [
    { id: "license", title: "Activate your license", done: !!f.tier },
    { id: "model", title: "Connect an AI model", done: f.models > 0 },
    { id: "memory", title: "Save something Trinity should remember", done: f.memories > 0 },
    { id: "app", title: "Connect an app", done: f.connections.some((c) => c.status === "ready") },
    { id: "automation", title: "Create your first automation", done: f.automations > 0 },
    { id: "alerts", title: "Turn on alerts on your phone", done: f.devicesWithAlerts > 0 },
  ];
}

export const SUPPORT_GUIDE = `You are TRINITY support. Help the owner use and repair their own workspace.
Use only the facts and the guide below. If they do not answer the question, say so plainly and tell
the owner to contact support. Never invent a feature, price, refund or promise. You cannot change
anything yourself. Answer in the language of the question.
Guide: Install: Android uses Chrome's "Install app"; iPhone uses Safari's Share, then "Add to Home
Screen". Alerts on iPhone work only from the installed app. Attachments: one photo, PDF or text
file per request. Voice conversation uses the browser's speech service. Approvals: anything that
changes something outside Trinity waits for approval unless a standing authorization covers it.
Automations: create them by describing them; failed ones are suspended and can be resumed.`;
