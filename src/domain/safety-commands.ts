/** Chat can only make the system do less. Anything that starts or approves work needs the screen,
 * so a pasted or injected sentence can never widen what happens. */
export type SafetyCommand = "stop_actions" | "pause_missions";

const PHRASES: Record<SafetyCommand, RegExp> = {
  stop_actions:
    /^(stop|halt) (all )?actions$|^(detén|det[eé]n|para|detener) (todas )?las acciones$/i,
  pause_missions: /^pause (all )?missions$|^(pausa|pausar) (todas )?las misiones$/i,
};

/** Exact whole-message match only: discussing a command must not execute it. */
export function parseSafetyCommand(text: string): SafetyCommand | null {
  const clean = text.trim().replace(/[.!¡]/g, "").replace(/\s+/g, " ");
  return (Object.keys(PHRASES) as SafetyCommand[]).find((k) => PHRASES[k].test(clean)) ?? null;
}
