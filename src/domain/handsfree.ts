/** What hands-free mode understands and says. Pure, so it can be tested without a microphone. */
export type VoiceLang = "en" | "es";

const WAKE = /^\s*(?:(?:hey|hi|ok|okay|oye|hola)[\s,]+)?(?:trinity|jarvis)\b[\s,.:!?]*(.*)$/is;

/** null when Trinity was not addressed; "" when only the name was said. */
export function wakeCommand(heard: string): string | null {
  const match = WAKE.exec(heard);
  return match ? match[1]!.trim() : null;
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[¿?¡!.,]/g, "")
    .trim();
export const isStopRequest = (s: string) =>
  /^(stop|stop listening|goodbye|that's all|para|deja de escuchar|adiós|eso es todo)$/.test(
    plain(s),
  );
export const isBriefRequest = (s: string) =>
  /^(brief me|my brief|what's my brief|give me my brief|what's on today|dame mi resumen|mi resumen|qué tengo hoy)$/.test(
    plain(s),
  );

export interface BriefInput {
  name: string;
  hour: number;
  today: string;
  tasks: { title: string; date?: string }[];
  approvals: number;
  suggestion?: string;
}

/** Built from what is already in the workspace: no model call, no cost, nothing invented. */
export function spokenBrief(input: BriefInput, lang: VoiceLang): string {
  const es = lang === "es";
  const due = input.tasks.filter((t) => t.date && t.date.slice(0, 10) <= input.today);
  const first = due[0] ?? input.tasks[0];
  const hello = es
    ? input.hour < 12
      ? "Buenos días"
      : input.hour < 19
        ? "Buenas tardes"
        : "Buenas noches"
    : input.hour < 12
      ? "Good morning"
      : input.hour < 18
        ? "Good afternoon"
        : "Good evening";
  const lines = [`${hello}${input.name ? `, ${input.name}` : ""}.`];
  lines.push(
    es
      ? `Tareas abiertas: ${input.tasks.length}. Para hoy o atrasadas: ${due.length}.`
      : `Open tasks: ${input.tasks.length}. Due today or overdue: ${due.length}.`,
  );
  if (input.approvals)
    lines.push(
      es
        ? `Esperan tu aprobación: ${input.approvals}.`
        : `Waiting for your approval: ${input.approvals}.`,
    );
  if (first) lines.push(es ? `Empieza por: ${first.title}.` : `Start with: ${first.title}.`);
  if (input.suggestion)
    lines.push(es ? `También noté: ${input.suggestion}` : `I also noticed: ${input.suggestion}`);
  return lines.join(" ");
}

/** Voice callbacks must stay inside the workspace and lifecycle that authorized listening. */
export function voiceContextAllowed(state: {
  hidden: boolean;
  paused: boolean;
  currentScope: string;
  sessionScope: string;
}): boolean {
  return !state.hidden && !state.paused && state.currentScope === state.sessionScope;
}
