import { playSample } from "@/domain/plays";
import { classifyRequest, isSensitive } from "@/domain/approvals";
import { activeScope, inScope } from "@/domain/context";
import { hasFeature } from "@/domain/entitlements";
import type { ActiveContext } from "@/domain/context";
import type { ActionApproval, L, Lang, MessageCard, PulseState } from "@/domain/types";
import { localize } from "@/i18n";
import type { AppState } from "@/store/store";

const b = (en: string, es: string): L => ({ en, es });

export interface ComposedReply {
  text: string;
  cards: MessageCard[];
  /** Orb states to pass through before speaking. */
  stages: PulseState[];
  endState: PulseState;
  approval?: Omit<ActionApproval, "id" | "status" | "createdAt">;
  memorySuggestion?: string;
  /** Set when the customer asked, in words, to move to another workspace. */
  switchTo?: { context: ActiveContext; title: string; welcome: string };
}

const OPENERS: Record<AppState["assistant"]["personality"], L> = {
  executive: b("Understood.", "Entendido."),
  friendly: b("Happy to help!", "¡Con mucho gusto!"),
  coach: b("Let's make it happen.", "Vamos a conseguirlo."),
  minimal: b("", ""),
  creative: b("Here's a way to look at it.", "Esta es una forma de verlo."),
};

const FOLLOWUPS: L[] = [
  b("Organize my day", "Organiza mi día"),
  b("Help me create a personal goal", "Ayúdame a crear un objetivo personal"),
  b("Create a morning briefing routine", "Crea una rutina de informe matutino"),
];

/**
 * Scripted demonstration replies. No AI model is called: the text is assembled
 * from the customer's own demo workspace so the interface can be evaluated honestly.
 */
export function composeReply(input: string, s: AppState): ComposedReply {
  const lang: Lang = s.preferences.language;
  const L = (v: L) => localize(v, lang);
  const scope = activeScope(s.context);
  const open = inScope(s.items, scope).filter((i) => i.status === "open");
  const opener = L(OPENERS[s.assistant.personality]);
  // "Brief" from the quick-start questions keeps only the first sentence of each reply.
  const brief = s.assistant.calibration.informationStyle === "brief";
  const trim = (body: string) => (brief ? (/^.*?[.!?](?=\s|$)/.exec(body)?.[0] ?? body) : body);
  const say = (body: L) => [brief ? "" : opener, trim(L(body))].filter(Boolean).join(" ");
  const followups: MessageCard = { kind: "followups", options: FOLLOWUPS };
  const text = input.toLowerCase();
  const kind = classifyRequest(input);

  const sample = playSample(input);
  if (sample)
    return {
      text: `${L(b("Sample answer, demonstration only:", "Respuesta de ejemplo, solo demostración:"))} ${L(sample)}`,
      stages: ["processing", "generating"],
      cards: [followups],
      endState: "idle",
    };

  const toBusiness =
    /switch to (my |the )?(business|work)|cambia(r)? a(l)? (mi )?(negocio|espacio de negocio|trabajo)/.test(
      text,
    );
  const toPersonal =
    /switch to (my |the )?personal|cambia(r)? a(l)? (mi )?(espacio )?personal/.test(text);
  if (toBusiness || toPersonal) {
    const business = toBusiness ? s.businesses[0] : undefined;
    if (toBusiness && (!hasFeature(s.license.tier, "workspace.business") || !business)) {
      return {
        text: say(
          hasFeature(s.license.tier, "workspace.business")
            ? b(
                "There is no business workspace yet. Add your business and I will switch to it.",
                "Aún no hay un espacio de negocio. Añade tu negocio y cambiaré a él.",
              )
            : b(
                "Business workspaces are part of TRINITY ONE PRO. Your personal assistant keeps working exactly as it does now.",
                "Los espacios de negocio forman parte de TRINITY ONE PRO. Tu asistente personal sigue funcionando igual que ahora.",
              ),
        ),
        cards: [
          {
            kind: "action",
            title: b("Business workspace", "Espacio de negocio"),
            body: b(
              "Personal and business context are never mixed.",
              "El contexto personal y el de negocio nunca se mezclan.",
            ),
            to: hasFeature(s.license.tier, "workspace.business") ? "/workspace/business" : "/plans",
            cta: hasFeature(s.license.tier, "workspace.business")
              ? b("Open business workspace", "Abrir espacio de negocio")
              : b("View plans", "Ver planes"),
          },
        ],
        stages: ["processing"],
        endState: "idle",
      };
    }
    const name = business ? business.name : L(b("Personal", "Personal"));
    const context: ActiveContext = business
      ? { mode: "business", businessId: business.id }
      : { mode: "personal", businessId: null };
    return {
      text: say(
        b(
          `Switching to ${name}. This conversation stays where it is; nothing from it is carried across.`,
          `Cambiando a ${name}. Esta conversación se queda donde está; no se traslada nada de ella.`,
        ),
      ),
      cards: [
        {
          kind: "receipt",
          title: b(`Workspace: ${name}`, `Espacio: ${name}`),
          detail: b(
            "Demonstration: the switch happened inside this app only.",
            "Demostración: el cambio ocurrió solo dentro de esta app.",
          ),
        },
      ],
      stages: ["processing"],
      endState: "idle",
      switchTo: {
        context,
        title: name,
        welcome: L(
          b(
            `You are now in ${name}. Only this workspace's goals, tasks and memory are in view.`,
            `Ahora estás en ${name}. Solo se ven los objetivos, tareas y memoria de este espacio.`,
          ),
        ),
      },
    };
  }

  if (isSensitive(kind)) {
    return {
      text: say(
        b(
          "This is a sensitive action, so I will not do it without your approval. Review the details below. In this demonstration nothing is sent, bought or changed outside the app.",
          "Esta es una acción sensible, así que no la haré sin tu aprobación. Revisa los detalles abajo. En esta demostración nada se envía, compra ni cambia fuera de la app.",
        ),
      ),
      cards: [],
      stages: ["processing", "planning"],
      endState: "awaiting_approval",
      approval: {
        kind,
        scope,
        title: input.trim().replace(/[.!?]+$/, ""),
        destination: b(
          "An external service — not connected in this demonstration",
          "Un servicio externo — no conectado en esta demostración",
        ),
        shared: b("Only the details in your request.", "Solo los detalles de tu petición."),
        consequences: b(
          "Others may see or rely on the result once it is carried out.",
          "Otras personas podrían ver el resultado o contar con él una vez realizado.",
        ),
        reversible: kind === "access_change",
      },
    };
  }

  const remember =
    /^(?:please\s+)?(?:remember that|remember|recuerda que|recuerda)\s+(.{4,})/i.exec(input.trim());
  if (remember?.[1]) {
    return {
      text: say(
        b(
          "I've added that to your pending memory suggestions. It becomes part of your Personal Brain only after you confirm it.",
          "Lo he añadido a tus sugerencias de memoria pendientes. Solo pasará a tu Cerebro Personal cuando lo confirmes.",
        ),
      ),
      cards: [
        {
          kind: "action",
          title: b("Review memory suggestion", "Revisar sugerencia de memoria"),
          body: remember[1],
          to: "/brain",
          cta: b("Open Brain", "Abrir Cerebro"),
        },
        followups,
      ],
      stages: ["processing", "planning"],
      endState: "completed",
      memorySuggestion: remember[1],
    };
  }

  if (
    /routine|automat|every (day|week|morning|weekday)|briefing|rutina|cada (d[ií]a|semana|ma[nñ]ana)|informe/.test(
      text,
    )
  ) {
    const prompt = /every|cada/.test(text)
      ? input.trim()
      : L(
          b(
            "Every weekday at 7 AM, review my calendar, summarize my important emails and prepare my top three priorities.",
            "Cada día laborable a las 7, revisa mi calendario, resume mis correos importantes y prepara mis tres prioridades.",
          ),
        );
    return {
      text: say(
        b(
          "I've prepared a structured preview of that routine. You can review every step, permission and safeguard before saving it. Test mode never contacts a real service.",
          "He preparado una vista previa estructurada de esa rutina. Puedes revisar cada paso, permiso y salvaguarda antes de guardarla. El modo de prueba nunca contacta con un servicio real.",
        ),
      ),
      cards: [
        {
          kind: "action",
          title: b("Automation preview", "Vista previa de la automatización"),
          body: prompt,
          to: "/actions",
          prompt,
          cta: b("Review in builder", "Revisar en el creador"),
        },
        followups,
      ],
      stages: ["processing", "planning"],
      endState: "completed",
    };
  }

  if (/research|compare|find out|look up|investiga|compara|averigua|busca/.test(text)) {
    return {
      text: say(
        b(
          "Here is how research results will be presented. No AI provider or web access is connected, so no real research was carried out.",
          "Así se presentarán los resultados de una investigación. No hay proveedor de IA ni acceso web conectados, así que no se ha investigado nada real.",
        ),
      ),
      cards: [
        {
          kind: "research",
          title: b(
            "Research summary — layout sample",
            "Resumen de investigación — muestra de formato",
          ),
          points: [
            b(
              "Key finding, with the source it came from.",
              "Hallazgo clave, con la fuente de la que procede.",
            ),
            b("Points where sources disagree.", "Puntos en los que las fuentes discrepan."),
            b("What is still unknown.", "Lo que aún se desconoce."),
          ],
          note: b(
            "Placeholder structure only. Connect a provider to receive real findings.",
            "Solo estructura de ejemplo. Conecta un proveedor para recibir hallazgos reales.",
          ),
        },
        followups,
      ],
      stages: ["processing", "researching", "generating"],
      endState: "idle",
    };
  }

  if (/goal|objetivo|meta\b/.test(text)) {
    return {
      text: say(
        b(
          "A good goal has a clear finish line and a first step you can take this week. Here is a starter you can save and then edit in your workspace.",
          "Un buen objetivo tiene una meta clara y un primer paso que puedas dar esta semana. Aquí tienes un punto de partida que puedes guardar y editar en tu espacio.",
        ),
      ),
      cards: [
        {
          kind: "tasks",
          category: "goals",
          saved: false,
          title: b("New goal — starter", "Nuevo objetivo — punto de partida"),
          items: [b("My new goal (rename me)", "Mi nuevo objetivo (cámbiame el nombre)")],
        },
        {
          kind: "tasks",
          category: "tasks",
          saved: false,
          title: b("First steps", "Primeros pasos"),
          items: [
            b("Write down why this goal matters", "Escribir por qué importa este objetivo"),
            b("Choose a date to finish", "Elegir una fecha de finalización"),
            b("Schedule the first 30-minute session", "Programar la primera sesión de 30 minutos"),
          ],
        },
        followups,
      ],
      stages: ["processing", "planning"],
      endState: "idle",
    };
  }

  if (/business|negocio|empresa|weekly/.test(text) && s.context.mode !== "business") {
    const allowed = hasFeature(s.license.tier, "workspace.business");
    return {
      text: say(
        allowed
          ? b(
              "Business information stays in its own workspace. Switch to your business and I will prepare priorities from what is stored there.",
              "La información del negocio permanece en su propio espacio. Cambia a tu negocio y prepararé las prioridades con lo que hay guardado allí.",
            )
          : b(
              "Business workspaces are part of TRINITY ONE PRO. Your personal assistant keeps working exactly as it does now.",
              "Los espacios de negocio forman parte de TRINITY ONE PRO. Tu asistente personal sigue funcionando igual que ahora.",
            ),
      ),
      cards: [
        allowed
          ? {
              kind: "action",
              title: b("Business workspace", "Espacio de negocio"),
              body: b(
                "Personal and business context are never mixed.",
                "El contexto personal y el de negocio nunca se mezclan.",
              ),
              to: "/workspace/business",
              cta: b("Open business workspace", "Abrir espacio de negocio"),
            }
          : {
              kind: "action",
              title: b("Compare plans", "Comparar planes"),
              body: b("See what each tier includes.", "Consulta qué incluye cada nivel."),
              to: "/plans",
              cta: b("View plans", "Ver planes"),
            },
        followups,
      ],
      stages: ["processing", "planning"],
      endState: "idle",
    };
  }

  if (/project|proyecto/.test(text)) {
    const projects = open.filter((i) => i.category === "projects");
    return {
      text: say(
        projects.length
          ? b(
              "These are the open projects stored in this workspace. Open the workspace to reorder them or add next steps.",
              "Estos son los proyectos abiertos guardados en este espacio. Abre el espacio para reordenarlos o añadir próximos pasos.",
            )
          : b(
              "There are no projects in this workspace yet. Add your first one and I will help you break it down.",
              "Aún no hay proyectos en este espacio. Añade el primero y te ayudaré a desglosarlo.",
            ),
      ),
      cards: [
        {
          kind: "action",
          title: b("Projects", "Proyectos"),
          body:
            projects.map((p) => `• ${L(p.title)}`).join("\n") ||
            L(b("No projects yet.", "Aún no hay proyectos.")),
          to: s.context.mode === "business" ? "/workspace/business" : "/workspace/personal",
          cta: b("Open workspace", "Abrir espacio"),
        },
        followups,
      ],
      stages: ["processing", "planning"],
      endState: "idle",
    };
  }

  if (/day|today|priorit|organi|plan|d[ií]a|hoy|prioridad/.test(text)) {
    const dated = open
      .filter(
        (i) => i.category === "tasks" || i.category === "calendar" || i.category === "meetings",
      )
      .sort((a, c) => (a.date ?? "9").localeCompare(c.date ?? "9"))
      .slice(0, 4);
    return {
      text: say(
        dated.length
          ? b(
              "Here is a suggested order, built from the items stored in this workspace. No calendar or inbox is connected, so nothing outside the app was read.",
              "Este es un orden sugerido a partir de lo guardado en este espacio. No hay calendario ni correo conectados, así que no se ha leído nada fuera de la app.",
            )
          : b(
              "This workspace has no open tasks or appointments yet. Add a few and I will propose an order for your day.",
              "Este espacio aún no tiene tareas ni citas abiertas. Añade algunas y te propondré un orden para tu día.",
            ),
      ),
      cards: [
        ...(dated.length
          ? [
              {
                kind: "research",
                title: b("Suggested order for today", "Orden sugerido para hoy"),
                points: dated.map((d) => d.title),
                note: b(
                  "Based on sample workspace items only.",
                  "Basado solo en elementos de ejemplo del espacio.",
                ),
              } satisfies MessageCard,
            ]
          : []),
        {
          kind: "action",
          title: b("Today", "Hoy"),
          body: b(
            "See your briefing, priorities and suggestions.",
            "Consulta tu informe, prioridades y sugerencias.",
          ),
          to: "/today",
          cta: b("Open Today", "Abrir Hoy"),
        },
        followups,
      ],
      stages: ["processing", "planning"],
      endState: "idle",
    };
  }

  return {
    text: say(
      b(
        "This is a demonstration reply. No AI provider is connected yet, so I can't answer open questions for real. Try one of the examples below to see how I prepare plans, routines, approvals and research.",
        "Esta es una respuesta de demostración. Aún no hay un proveedor de IA conectado, así que no puedo responder de verdad a preguntas abiertas. Prueba uno de los ejemplos de abajo para ver cómo preparo planes, rutinas, aprobaciones e investigaciones.",
      ),
    ),
    cards: [followups],
    stages: ["processing", "planning"],
    endState: "idle",
  };
}
