import type { ActionKind, AutonomyMode } from "./types";

/**
 * Sensitive actions keep their approval requirement at every autonomy level.
 * Higher autonomy only changes how routine actions are handled.
 */
export const SENSITIVE_KINDS: readonly ActionKind[] = [
  "purchase",
  "transfer",
  "message",
  "access_change",
  "irreversible",
];

export function isSensitive(kind: ActionKind): boolean {
  return SENSITIVE_KINDS.includes(kind);
}

/** `always` lists the routine kinds the customer asked to approve every time during calibration. */
export function requiresApproval(
  kind: ActionKind,
  mode: AutonomyMode,
  always: readonly ActionKind[] = [],
): boolean {
  if (isSensitive(kind)) return true;
  if (always.includes(kind)) return true;
  // Copilot only suggests and drafts: the customer confirms everything.
  return mode === "copilot";
}

export interface ExecutionGate {
  allowed: boolean;
  reason: "ok" | "paused" | "approval_required";
}

/** The emergency pause wins over every other rule. */
export function canExecute(input: {
  paused: boolean;
  kind: ActionKind;
  mode: AutonomyMode;
  approved: boolean;
}): ExecutionGate {
  if (input.paused) return { allowed: false, reason: "paused" };
  if (requiresApproval(input.kind, input.mode) && !input.approved) {
    return { allowed: false, reason: "approval_required" };
  }
  return { allowed: true, reason: "ok" };
}

const SENSITIVE_WORDS: [RegExp, ActionKind][] = [
  [/\b(buy|purchase|order|book and pay|compra|comprar|pedir)\b/i, "purchase"],
  [/\b(transfer|wire|pay|payment|transferir|pagar|pago)\b/i, "transfer"],
  [/\b(send|email|reply|message|post|publish|enviar|envía|responder|publicar)\b/i, "message"],
  [
    /\b(share access|grant|revoke|password|permission|acceso|contraseña|permiso)\b/i,
    "access_change",
  ],
  [/\b(delete|remove permanently|cancel subscription|eliminar|borrar|cancelar)\b/i, "irreversible"],
];

/** Classifies a plain-language request so the interface can show the right safeguard. */
export function classifyRequest(text: string): ActionKind {
  for (const [pattern, kind] of SENSITIVE_WORDS) {
    if (pattern.test(text)) return kind;
  }
  if (/\b(remind|reminder|recordar|recuérdame)\b/i.test(text)) return "reminder";
  if (/\b(draft|write|prepare|redacta|prepara|escribe)\b/i.test(text)) return "draft";
  return "organize";
}
