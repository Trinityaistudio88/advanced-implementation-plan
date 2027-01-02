/**
 * What Trinity offers a person first, from the parts of life they chose and the time of day.
 * Pure, so every screen shows the same thing and it can be tested.
 */
export const LIFE_AREAS = ["business", "family", "health", "money", "learning", "home"] as const;
export type LifeArea = (typeof LIFE_AREAS)[number];
export type Daypart = "morning" | "midday" | "evening";

export const daypart = (hour: number): Daypart =>
  hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "midday" : "evening";

export interface Ritual {
  id: string;
  area: LifeArea | null;
  title: { en: string; es: string };
  prompt: { en: string; es: string };
}

const ritual = (
  id: string,
  area: LifeArea | null,
  en: string,
  es: string,
  askEn: string,
  askEs: string,
): Ritual => ({ id, area, title: { en, es }, prompt: { en: askEn, es: askEs } });

const OPENING: Record<Daypart, Ritual> = {
  morning: ritual(
    "open",
    null,
    "Plan my day",
    "Planifica mi día",
    "Plan my day.",
    "Planifica mi día.",
  ),
  midday: ritual(
    "reset",
    null,
    "Reset the afternoon",
    "Reordena la tarde",
    "Help me decide what matters for the rest of today.",
    "Ayúdame a decidir qué importa el resto de hoy.",
  ),
  evening: ritual(
    "close",
    null,
    "Close the day",
    "Cierra el día",
    "Help me close today and set up tomorrow.",
    "Ayúdame a cerrar el día y preparar mañana.",
  ),
};

const BY_AREA: Record<LifeArea, Ritual> = {
  business: ritual(
    "business",
    "business",
    "Win a customer",
    "Gana un cliente",
    "Draft a sales follow-up for a lead who went quiet.",
    "Redacta un seguimiento para un cliente que no respondió.",
  ),
  money: ritual(
    "money",
    "money",
    "Check my money",
    "Revisa mi dinero",
    "Help me with a budget check for this month.",
    "Ayúdame a revisar mi presupuesto de este mes.",
  ),
  family: ritual(
    "family",
    "family",
    "Organize home life",
    "Organiza la casa",
    "Organize our household week.",
    "Organiza la semana de la casa.",
  ),
  health: ritual(
    "health",
    "health",
    "Build a habit",
    "Crea un hábito",
    "Help me build a habit I can keep.",
    "Ayúdame a crear un hábito que pueda mantener.",
  ),
  learning: ritual(
    "learning",
    "learning",
    "Learn something",
    "Aprende algo",
    "Teach me one useful thing in ten minutes. Ask what subject first.",
    "Enséñame algo útil en diez minutos. Primero pregunta el tema.",
  ),
  home: ritual(
    "home",
    "home",
    "Run the house",
    "Lleva la casa",
    "Make a plan for the chores and errands at home.",
    "Haz un plan para las tareas y recados de la casa.",
  ),
};

export const isLifeArea = (v: string): v is LifeArea =>
  (LIFE_AREAS as readonly string[]).includes(v);

/** The time-of-day ritual first, then one per chosen area, in the order chosen. */
export function forYou(areas: readonly string[], hour: number): Ritual[] {
  const chosen = [...new Set(areas.filter(isLifeArea))].slice(0, 3);
  return [OPENING[daypart(hour)], ...chosen.map((a) => BY_AREA[a])];
}
