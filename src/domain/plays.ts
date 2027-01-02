/**
 * One-tap plays: a person fills a blank or two and gets finished work. Each play names the
 * library skill it uses, so the server's plan check on that skill is what actually gates it.
 */
import { SKILL_LIBRARY } from "./skills/library";
import { TIER_ORDER, tierRank } from "./entitlements";
import type { Tier } from "./types";

type Both = { en: string; es: string };
const b = (en: string, es: string): Both => ({ en, es });
export const PLAY_ANSWER_LIMIT = 600;

export interface Play {
  id: string;
  skill: string;
  title: Both;
  blurb: Both;
  fields: { id: string; label: Both; example: Both }[];
  ask: Both;
  sample: Both;
}

const play = (
  id: string,
  skill: string,
  title: Both,
  blurb: Both,
  ask: Both,
  fields: [string, Both, Both][],
  sample: Both,
): Play => ({
  id,
  skill,
  title,
  blurb,
  ask,
  fields: fields.map(([id, label, example]) => ({ id, label, example })),
  sample,
});

export const PLAYS: readonly Play[] = [
  play(
    "plan-day",
    "daily-planner",
    b("Plan my day", "Planifica mi día"),
    b("Three priorities and a schedule", "Tres prioridades y un horario"),
    b("Plan my day. On my plate:", "Planifica mi día. Tengo pendiente:"),
    [
      [
        "list",
        b("What is on your plate?", "¿Qué tienes pendiente?"),
        b(
          "Dentist at 3, send two quotes, gym",
          "Dentista a las 3, enviar dos cotizaciones, gimnasio",
        ),
      ],
    ],
    b(
      "Top three: send both quotes, keep the dentist at 3, short gym session. 9:00 quotes, 11:00 calls, 15:00 dentist, 18:00 gym.",
      "Tres prioridades: enviar las cotizaciones, dentista a las 3, gimnasio corto. 9:00 cotizaciones, 11:00 llamadas, 15:00 dentista, 18:00 gimnasio.",
    ),
  ),
  play(
    "hard-message",
    "clear-writing",
    b("Write a hard message", "Escribe un mensaje difícil"),
    b("Calm, clear and ready to send", "Claro, calmado y listo para enviar"),
    b("Write this message for me:", "Escríbeme este mensaje:"),
    [
      ["who", b("Who is it for?", "¿Para quién es?"), b("My landlord", "Mi arrendador")],
      [
        "what",
        b("What do you need to say?", "¿Qué necesitas decir?"),
        b("The heater has been broken for a week", "La calefacción lleva una semana dañada"),
      ],
    ],
    b(
      "Hello, the heater has not worked for a week. Could you send someone by Friday? Any morning works for me. Thank you.",
      "Hola, la calefacción no funciona desde hace una semana. ¿Puede enviar a alguien antes del viernes? Cualquier mañana me sirve. Gracias.",
    ),
  ),
  play(
    "decide",
    "decision-helper",
    b("Help me decide", "Ayúdame a decidir"),
    b("A clear recommendation", "Una recomendación clara"),
    b("Help me decide:", "Ayúdame a decidir:"),
    [
      [
        "options",
        b("What are you choosing between?", "¿Entre qué opciones?"),
        b("Keep my car or lease a new one", "Seguir con mi carro o arrendar uno nuevo"),
      ],
    ],
    b(
      "Keep the car for now. It costs less while repairs stay small. I would change my mind if one repair passed a few months of lease payments.",
      "Quédate con el carro por ahora. Cuesta menos mientras los arreglos sean pequeños. Cambiaría de idea si un arreglo superara varios meses de arriendo.",
    ),
  ),
  play(
    "trip",
    "trip-planner",
    b("Plan a trip", "Planea un viaje"),
    b("Day by day, within budget", "Día a día y dentro del presupuesto"),
    b("Plan a trip:", "Planea un viaje:"),
    [
      [
        "trip",
        b("Where, when and budget?", "¿Dónde, cuándo y presupuesto?"),
        b("Cartagena, 3 days, modest budget", "Cartagena, 3 días, presupuesto moderado"),
      ],
    ],
    b(
      "Day 1: old town on foot. Day 2: islands by boat. Day 3: fort and market. Book the boat first and check prices.",
      "Día 1: centro histórico a pie. Día 2: islas en lancha. Día 3: castillo y mercado. Reserva la lancha primero y confirma precios.",
    ),
  ),
  play(
    "win-back",
    "sales-follow-up",
    b("Win back a quiet lead", "Recupera un cliente"),
    b("A follow-up that gets answers", "Un seguimiento que sí responden"),
    b("Write a follow-up for this quiet lead:", "Redacta un seguimiento para este cliente:"),
    [
      [
        "lead",
        b("Who and what did they want?", "¿Quién y qué quería?"),
        b("Maria, a kitchen repaint", "María, pintar la cocina"),
      ],
      [
        "last",
        b("What happened last?", "¿Qué pasó al final?"),
        b("Sent the quote 10 days ago", "Envié la cotización hace 10 días"),
      ],
    ],
    b(
      "Hi Maria, I am holding a slot next week for your kitchen. Want it, or should I release it?",
      "Hola María, tengo un espacio la próxima semana para tu cocina. ¿Lo quieres o lo libero?",
    ),
  ),
  play(
    "weekly-numbers",
    "weekly-business-review",
    b("Review my week's numbers", "Revisa mis cifras"),
    b("What is holding growth back", "Qué frena tu crecimiento"),
    b(
      "Do a weekly business review with these numbers:",
      "Haz la revisión semanal con estas cifras:",
    ),
    [
      [
        "numbers",
        b("This week and last week", "Esta semana y la anterior"),
        b("Leads 20 then 14, sales 5 then 5", "Prospectos 20 y 14, ventas 5 y 5"),
      ],
    ],
    b(
      "Leads fell from 20 to 14 while sales held at 5, so traffic is the constraint. Three actions with owners and dates follow.",
      "Los prospectos bajaron de 20 a 14 y las ventas siguieron en 5: el freno es el tráfico. Siguen tres acciones con responsable y fecha.",
    ),
  ),
  play(
    "quote",
    "quote-builder",
    b("Build a quote", "Arma una cotización"),
    b("Priced and ready to send", "Con precios y lista para enviar"),
    b("Build a quote for this job:", "Arma una cotización para este trabajo:"),
    [
      [
        "job",
        b("Job, costs and your rate", "Trabajo, costos y tu tarifa"),
        b(
          "Fence repair, materials 120, 4 hours at 40",
          "Arreglo de cerca, materiales 120, 4 horas a 40",
        ),
      ],
    ],
    b(
      "Materials 120 plus labor 160 is 280 before tax and margin. Scope, what is not included and a validity date are listed.",
      "Materiales 120 más mano de obra 160 son 280 antes de impuestos y margen. Incluye alcance, exclusiones y vigencia.",
    ),
  ),
  play(
    "review-reply",
    "review-reply",
    b("Answer a review", "Responde una reseña"),
    b("Protect your reputation", "Cuida tu reputación"),
    b(
      "Reply to a review for my business. The review:",
      "Responde una reseña de mi negocio. La reseña:",
    ),
    [
      [
        "review",
        b("Paste the review", "Pega la reseña"),
        b("Great work but they arrived late", "Buen trabajo pero llegaron tarde"),
      ],
    ],
    b(
      "Thank you for the kind words, and I am sorry we were late. Message me and I will make it right.",
      "Gracias por tus palabras y perdón por la demora. Escríbeme y lo compensamos.",
    ),
  ),
];

/** The council seats: every advisor that only the top plan has. */
export const ADVISORS = SKILL_LIBRARY.filter((s) => s.tier === "omni");
export const COUNCIL_SEATS = 3;

export function playTier(p: Play): Tier {
  return SKILL_LIBRARY.find((s) => s.name === p.skill)?.tier ?? TIER_ORDER[TIER_ORDER.length - 1]!;
}

export const sortedPlays = () =>
  [...PLAYS].sort((a, b) => tierRank(playTier(a)) - tierRank(playTier(b)));

const clean = (v: string | undefined) => (v ?? "").trim().slice(0, PLAY_ANSWER_LIMIT);

/** Null until every blank is filled, so a play never sends a half question. */
export function playRequest(p: Play, values: Record<string, string>, lang: "en" | "es") {
  const answers = p.fields.map((f) => [f.label[lang], clean(values[f.id])] as const);
  if (answers.some(([, v]) => !v)) return null;
  // A request that already ends by introducing its one answer does not repeat the question.
  const single = answers.length === 1 && p.ask[lang].endsWith(":");
  const body = answers.map(([l, v]) => (single ? v : `${l} ${v}`)).join(". ");
  return `/${p.skill} ${p.ask[lang]} ${body}`;
}

export function councilRequest(seats: readonly string[], question: string) {
  const chosen = ADVISORS.filter((a) => seats.includes(a.name)).slice(0, COUNCIL_SEATS);
  const q = clean(question);
  return chosen.length && q ? `${chosen.map((a) => `/${a.name}`).join(" ")} ${q}` : null;
}

const SEAT_SAMPLE: Record<string, Both> = {
  "board-advisor": b(
    "the bet is that customers stay at a higher price.",
    "la apuesta es que los clientes se queden con un precio mayor.",
  ),
  "cash-flow-forecaster": b(
    "a small rise helps cash only if you keep most sales.",
    "una subida pequeña ayuda a la caja solo si conservas casi todas las ventas.",
  ),
  "negotiation-coach": b(
    "offer loyal customers their old price for one more month.",
    "ofrece a tus clientes fieles el precio anterior un mes más.",
  ),
  "red-team": b(
    "a cheaper rival could take your price-sensitive buyers.",
    "un rival más barato podría llevarse a quienes miran el precio.",
  ),
  "launch-commander": b(
    "announce the change early and say what they get.",
    "anuncia el cambio con tiempo y di qué reciben.",
  ),
  "growth-strategist": b(
    "more repeat visits may matter more than price.",
    "más clientes que vuelven puede importar más que el precio.",
  ),
};

/** The demonstration's worked example for a play or a council request. */
export function playSample(request: string): Both | null {
  const names = [...request.matchAll(/(?:^|\s)\/([a-z0-9-]+)/g)].map((m) => m[1]);
  const seats = ADVISORS.filter((a) => names.includes(a.name));
  if (seats.length) {
    const views = (lang: "en" | "es") =>
      seats.map((a) => `${a.title[lang]}: ${SEAT_SAMPLE[a.name]?.[lang] ?? ""}`).join(" ");
    return b(
      `${views("en")} Verdict: test it on a small group for two weeks before changing everything.`,
      `${views("es")} Veredicto: pruébalo con un grupo pequeño durante dos semanas antes de cambiarlo todo.`,
    );
  }
  return PLAYS.find((p) => names.includes(p.skill))?.sample ?? null;
}
