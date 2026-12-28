import type { Feature } from "./entitlements";
import type { PackId } from "./pricing";
import type { L } from "./types";

const b = (en: string, es: string): L => ({ en, es });

export interface PackTemplate {
  id: string;
  category: string;
  prompt: L;
  /** Connections the routine reads from once it runs for real. */
  needs: string[];
}

export interface EnhancementPack {
  id: PackId;
  name: string;
  summary: string;
  /** Saving a template as a routine still needs this feature on the customer's plan. */
  requires: Feature;
  templates: PackTemplate[];
}

/** Ready-to-customize routines. Installing one never turns on a connection or an external action. */
export const QUICKSTART: EnhancementPack = {
  id: "quickstart",
  name: "QuickStart Automation Pack",
  summary: "Twelve ready-to-customize routines with setup guidance.",
  requires: "automation.builder",
  templates: [
    {
      id: "qs_morning",
      category: "Morning briefing",
      needs: ["Calendar", "Email"],
      prompt: b(
        "Every weekday at 7 AM, review my calendar, summarize my important emails and prepare my top three priorities.",
        "Cada día laborable a las 7, revisa mi calendario, resume mis correos importantes y prepara mis tres prioridades.",
      ),
    },
    {
      id: "qs_evening",
      category: "Evening review",
      needs: [],
      prompt: b(
        "Every day at 9 PM, summarize what I completed and remind me of tomorrow's first task.",
        "Cada día a las 21, resume lo que completé y recuérdame la primera tarea de mañana.",
      ),
    },
    {
      id: "qs_weekly",
      category: "Weekly planning",
      needs: ["Calendar"],
      prompt: b(
        "Every Sunday at 6 PM, review my goals and prepare a plan for the week.",
        "Cada domingo a las 18, revisa mis objetivos y prepara un plan para la semana.",
      ),
    },
    {
      id: "qs_meeting",
      category: "Meeting preparation",
      needs: ["Calendar"],
      prompt: b(
        "Every weekday at 8 AM, prepare notes for each meeting in my calendar.",
        "Cada día laborable a las 8, prepara notas para cada reunión de mi calendario.",
      ),
    },
    {
      id: "qs_goals",
      category: "Goal review",
      needs: [],
      prompt: b(
        "Every Friday at 5 PM, review my goals and summarize my progress.",
        "Cada viernes a las 17, revisa mis objetivos y resume mi progreso.",
      ),
    },
    {
      id: "qs_personal",
      category: "Personal organization",
      needs: [],
      prompt: b(
        "Every Monday at 8 AM, list my open personal tasks by due date.",
        "Cada lunes a las 8, enumera mis tareas personales abiertas por fecha.",
      ),
    },
    {
      id: "qs_projects",
      category: "Project prioritization",
      needs: [],
      prompt: b(
        "Every Monday at 9 AM, review my projects and prepare the three most important next steps.",
        "Cada lunes a las 9, revisa mis proyectos y prepara los tres próximos pasos más importantes.",
      ),
    },
    {
      id: "qs_followup",
      category: "Business follow-up",
      needs: ["CRM", "Email"],
      prompt: b(
        "Every Friday at 3 PM, list customers without a reply and draft a follow-up for each.",
        "Cada viernes a las 15, enumera los clientes sin respuesta y redacta un seguimiento para cada uno.",
      ),
    },
    {
      id: "qs_content",
      category: "Content planning",
      needs: [],
      prompt: b(
        "Every Monday at 10 AM, prepare three content ideas for the week.",
        "Cada lunes a las 10, prepara tres ideas de contenido para la semana.",
      ),
    },
    {
      id: "qs_email",
      category: "Email organization",
      needs: ["Email"],
      prompt: b(
        "Every weekday at 4 PM, summarize my unread emails and list the ones that need a reply.",
        "Cada día laborable a las 16, resume mis correos sin leer y enumera los que necesitan respuesta.",
      ),
    },
    {
      id: "qs_learning",
      category: "Personal learning",
      needs: [],
      prompt: b(
        "Every Wednesday at 7 PM, prepare a 30-minute study session for my learning goal.",
        "Cada miércoles a las 19, prepara una sesión de estudio de 30 minutos para mi objetivo de aprendizaje.",
      ),
    },
    {
      id: "qs_accountability",
      category: "Routine accountability",
      needs: [],
      prompt: b(
        "Every day at 8 PM, review my habits and remind me of the ones I missed.",
        "Cada día a las 20, revisa mis hábitos y recuérdame los que no cumplí.",
      ),
    },
  ],
};

export const PACKS: Record<PackId, EnhancementPack> = { quickstart: QUICKSTART };
