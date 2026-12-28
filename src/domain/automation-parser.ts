import { classifyRequest, isSensitive } from "./approvals";
import type { Automation, Lang } from "./types";

export type AutomationDraft = Omit<Automation, "id" | "scope" | "enabled" | "lastTest">;

const WORDS = {
  en: {
    weekday: "Every weekday",
    daily: "Every day",
    weekly: "Every week",
    monthly: "Every month",
    on: "Every",
    at: "at",
    manual: "When you ask",
    manualSchedule: "No schedule — runs only on request",
    read: "Read",
    act: "Act on your behalf — asks for approval every time",
    notes: "Create notes and tasks inside Trinity",
    result: "Result note in Actions",
    summary: "Written summary",
    priorities: "Priority list",
    briefing: "Briefing",
    reminder: "Reminder",
    usage: (n: number) =>
      `${n} assistant step${n === 1 ? "" : "s"} per run. Usage is not measured in the demonstration.`,
    error: "Retries up to 3 times with increasing delays, then pauses safely and notifies you.",
    quiet: "Skips notifications during quiet hours",
    paused: "Does not run while the emergency pause is on",
    step: "Carry out the request",
    integ: {
      calendar: "Calendar",
      email: "Email",
      drive: "Documents",
      telegram: "Telegram",
      crm: "CRM",
      tasks: "Tasks",
    },
    days: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  },
  es: {
    weekday: "Cada día laborable",
    daily: "Cada día",
    weekly: "Cada semana",
    monthly: "Cada mes",
    on: "Cada",
    at: "a las",
    manual: "Cuando lo pidas",
    manualSchedule: "Sin horario — solo se ejecuta a petición",
    read: "Leer",
    act: "Actuar en tu nombre — pide aprobación cada vez",
    notes: "Crear notas y tareas dentro de Trinity",
    result: "Nota de resultado en Acciones",
    summary: "Resumen escrito",
    priorities: "Lista de prioridades",
    briefing: "Informe",
    reminder: "Recordatorio",
    usage: (n: number) =>
      `${n} paso${n === 1 ? "" : "s"} del asistente por ejecución. El uso no se mide en la demostración.`,
    error:
      "Reintenta hasta 3 veces con esperas crecientes; después se pausa de forma segura y te avisa.",
    quiet: "Omite notificaciones durante las horas de silencio",
    paused: "No se ejecuta mientras la pausa de emergencia está activa",
    step: "Realizar la solicitud",
    integ: {
      calendar: "Calendario",
      email: "Correo",
      drive: "Documentos",
      telegram: "Telegram",
      crm: "CRM",
      tasks: "Tareas",
    },
    days: ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"],
  },
} as const;

const DAY_PATTERNS = [
  /\b(sunday|domingo)s?\b/i,
  /\b(monday|lunes)\b/i,
  /\b(tuesday|martes)\b/i,
  /\b(wednesday|mi[eé]rcoles)\b/i,
  /\b(thursday|jueves)\b/i,
  /\b(friday|viernes)\b/i,
  /\b(saturday|s[aá]bado)s?\b/i,
];

const INTEGRATION_PATTERNS: [keyof (typeof WORDS)["en"]["integ"], RegExp][] = [
  ["calendar", /\b(calendar|meeting|schedule|agenda|calendario|reuni[oó]n)/i],
  ["email", /\b(e-?mail|inbox|mail|correo|bandeja)/i],
  ["drive", /\b(document|drive|file|report|documento|archivo|informe)/i],
  ["telegram", /\btelegram\b/i],
  ["crm", /\b(crm|customer|client|lead|cliente)/i],
  ["tasks", /\b(task|to-?do|tarea|pendiente)/i],
];

function parseTime(text: string): string | null {
  const m = /\b(?:at|a las?)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const minutes = m[2] ?? "00";
  const suffix = (m[3] ?? "").toLowerCase().replace(/\./g, "");
  if (suffix === "pm" && hour < 12) hour += 12;
  if (suffix === "am" && hour === 12) hour = 0;
  if (hour > 23) return null;
  return `${String(hour).padStart(2, "0")}:${minutes}`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Turns a plain-language request into a structured, reviewable automation preview.
 * This is deterministic text analysis, not an AI model: the customer always reviews
 * and edits the result before saving.
 */
export function parseAutomation(prompt: string, lang: Lang = "en"): AutomationDraft {
  const w = WORDS[lang];
  const text = prompt.trim().replace(/\s+/g, " ");

  let cadence: string | null = null;
  if (/\b(every weekday|weekdays|each weekday|d[ií]as? laborables?|entre semana)\b/i.test(text))
    cadence = w.weekday;
  else if (
    /\b(every day|daily|each day|every morning|every evening|cada d[ií]a|diariamente|todas las ma[nñ]anas|todos los d[ií]as)\b/i.test(
      text,
    )
  )
    cadence = w.daily;
  else if (/\b(every month|monthly|cada mes|mensual)/i.test(text)) cadence = w.monthly;
  else {
    const dayIndex = DAY_PATTERNS.findIndex((p) => p.test(text));
    const day = dayIndex >= 0 ? w.days[dayIndex] : undefined;
    if (day && /\b(every|each|cada|todos los)\b/i.test(text)) cadence = `${w.on} ${day}`;
    else if (/\b(every week|weekly|cada semana|semanal)/i.test(text)) cadence = w.weekly;
  }
  const time = parseTime(text);
  const recurring = cadence !== null;
  const trigger = recurring ? (time ? `${cadence} ${w.at} ${time}` : cadence!) : w.manual;
  const schedule = recurring ? trigger : w.manualSchedule;

  // Remove the scheduling clause, then split the rest into individual steps.
  const body = text
    .replace(/^(every|each|cada|todos los|todas las)\b[^,]*,\s*/i, "")
    .replace(/\b(?:at|a las?)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?,?\s*/i, "")
    .replace(/\.$/, "");
  const steps = body
    .split(/,|;|\s+and then\s+|\s+and\s+|\s+then\s+|\s+y luego\s+|\s+y\s+|\s+luego\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 2)
    .map(capitalize);
  if (steps.length === 0) steps.push(w.step);

  const integrations = INTEGRATION_PATTERNS.filter(([, p]) => p.test(text)).map(
    ([k]) => w.integ[k],
  );
  const sensitiveSteps = steps.filter((s) => isSensitive(classifyRequest(s)));

  const outputs: string[] = [];
  if (/summar|resum/i.test(text)) outputs.push(w.summary);
  if (/priorit|prioridad/i.test(text)) outputs.push(w.priorities);
  if (/brief|informe/i.test(text)) outputs.push(w.briefing);
  if (/remind|recuerd|recordatorio/i.test(text)) outputs.push(w.reminder);
  if (outputs.length === 0) outputs.push(w.result);

  const permissions = [...integrations.map((i) => `${w.read} ${i.toLowerCase()}`), w.notes];
  if (sensitiveSteps.length > 0) permissions.push(w.act);

  const words = body.split(" ").slice(0, 6).join(" ");
  return {
    name: capitalize(words.length > 0 ? words : text.slice(0, 40)),
    prompt: text,
    recurring,
    trigger,
    schedule,
    conditions: [w.paused, ...(recurring ? [w.quiet] : [])],
    integrations,
    steps,
    outputs,
    permissions,
    approvals: sensitiveSteps,
    estimatedUsage: w.usage(steps.length),
    errorHandling: w.error,
  };
}
