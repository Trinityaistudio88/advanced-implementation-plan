import type { Tier } from "../types";

/** The ready-made skills each plan includes. Higher plans include everything below them. */
export interface LibrarySkill {
  name: string;
  tier: Tier;
  title: { en: string; es: string };
  description: { en: string; es: string };
  /** Words in a request that bring the skill in without being named. */
  triggers: string[];
  instructions: string;
}

export const SKILL_LIBRARY: readonly LibrarySkill[] = [
  {
    name: "trip-planner",
    tier: "essential",
    title: { en: "Trip planner", es: "Planificador de viajes" },
    description: {
      en: "Builds a realistic day-by-day trip.",
      es: "Arma un viaje realista día por día.",
    },
    triggers: ["plan a trip", "itinerary", "planea un viaje", "itinerario"],
    instructions:
      "# Trip planner\n\n## Steps\n1. Use the dates, budget and interests given; ask only for what changes the plan.\n2. Group each day by area and leave slack.\n3. Mark prices and opening times as things to check; never present them as confirmed.\n\n## Output\nA day-by-day plan, a budget outline, then what to book first.",
  },
  {
    name: "study-coach",
    tier: "essential",
    title: { en: "Study coach", es: "Coach de estudio" },
    description: {
      en: "Turns a topic into a plan and a quiz.",
      es: "Convierte un tema en un plan y un repaso.",
    },
    triggers: ["help me study", "study plan", "quiz me", "ayúdame a estudiar", "plan de estudio"],
    instructions:
      "# Study coach\n\n## Steps\n1. Find the goal and the time available.\n2. Explain the core idea plainly, then break the rest into short sessions.\n3. Ask one question at a time and correct gently.\n\n## Output\nThe plan, then the first question.",
  },
  {
    name: "lead-qualifier",
    tier: "pro",
    title: { en: "Lead qualifier", es: "Calificador de clientes" },
    description: {
      en: "Decides whether a lead is worth chasing.",
      es: "Decide si vale la pena seguir a un posible cliente.",
    },
    triggers: ["qualify this lead", "qualify a lead", "califica este cliente"],
    instructions:
      "# Lead qualifier\n\n## Steps\n1. Score need, budget, authority and timing from what was given; mark the unknowns.\n2. Say pursue, nurture or drop, and why.\n3. Write the two questions that would change the score.\n\n## Output\nVerdict, a short score table, then the next message.",
  },
  {
    name: "review-reply",
    tier: "pro",
    title: { en: "Review replies", es: "Respuestas a reseñas" },
    description: {
      en: "Answers public reviews calmly.",
      es: "Responde reseñas con calma.",
    },
    triggers: ["reply to a review", "bad review", "responder una reseña", "reseña"],
    instructions:
      "# Review replies\n\n## Steps\n1. Thank them and name the specific point raised.\n2. Never argue or reveal private details; offer a private channel to fix it.\n3. Promise only what the owner said they can do.\n\n## Output\nThe public reply, then the private follow-up.",
  },
  {
    name: "growth-strategist",
    tier: "omni",
    title: { en: "Growth strategist", es: "Estratega de crecimiento" },
    description: {
      en: "Finds the cheapest next way to grow.",
      es: "Encuentra la forma más económica de crecer.",
    },
    triggers: ["grow my business", "growth plan", "hacer crecer mi negocio", "plan de crecimiento"],
    instructions:
      "# Growth strategist\n\n## Steps\n1. Map how money comes in today from the facts given.\n2. Name the weakest step and three experiments to fix it, cheapest first.\n3. Give each a measure, a limit on spend and a date to stop.\n\n## Output\nThe weakest step, three experiments, then which to start.",
  },
  {
    name: "daily-planner",
    tier: "essential",
    title: { en: "Daily planner", es: "Planificador diario" },
    description: {
      en: "Turns a busy day into three priorities and a schedule.",
      es: "Convierte un día ocupado en tres prioridades y un horario.",
    },
    triggers: ["plan my day", "my day", "today", "planifica mi día", "mi día"],
    instructions:
      "# Daily planner\n\n## Steps\n1. List what is on the person's plate from what they wrote. Ask for missing fixed times only if the plan depends on them.\n2. Pick at most three outcomes that matter most and say why in a few words each.\n3. Place them in time blocks, hardest first, with breaks and a buffer.\n4. Name what to drop or move.\n\n## Output\nThree priorities, then a timed schedule, then one line on what can wait.",
  },
  {
    name: "clear-writing",
    tier: "essential",
    title: { en: "Clear writing", es: "Escritura clara" },
    description: {
      en: "Drafts and tightens messages and emails.",
      es: "Redacta y mejora mensajes y correos.",
    },
    triggers: [
      "write an email",
      "email",
      "message",
      "rewrite",
      "escribe un correo",
      "correo",
      "mensaje",
    ],
    instructions:
      "# Clear writing\n\n## Steps\n1. Identify the reader and the one action wanted from them.\n2. Lead with that action or answer.\n3. Cut filler and repeated points. Keep the person's own voice and facts. Invent nothing.\n\n## Output\nThe finished text, ready to send. Add a subject line for email.",
  },
  {
    name: "decision-helper",
    tier: "essential",
    title: { en: "Decision helper", es: "Ayuda para decidir" },
    description: {
      en: "Compares options and recommends one.",
      es: "Compara opciones y recomienda una.",
    },
    triggers: ["should i", "help me decide", "which one", "ayúdame a decidir", "debería"],
    instructions:
      "# Decision helper\n\n## Steps\n1. State the decision in one sentence.\n2. List the options, including doing nothing.\n3. Judge them on what the person said matters. Mark guesses as guesses.\n4. Recommend one and say what would change your mind.\n\n## Output\nRecommendation first, a short comparison table, then the next step.",
  },
  {
    name: "meeting-notes",
    tier: "essential",
    title: { en: "Meeting notes", es: "Notas de reunión" },
    description: {
      en: "Turns rough notes into decisions and tasks.",
      es: "Convierte apuntes en decisiones y tareas.",
    },
    triggers: ["meeting notes", "minutes", "notas de la reunión", "reunión"],
    instructions:
      "# Meeting notes\n\n## Steps\n1. Separate decisions, open questions and tasks.\n2. Give each task an owner and date only if the notes say so; otherwise write that it is missing.\n\n## Output\nDecisions, then tasks as a checklist, then open questions.",
  },
  {
    name: "weekly-business-review",
    tier: "pro",
    title: { en: "Weekly business review", es: "Revisión semanal del negocio" },
    description: {
      en: "Reads the week's numbers and sets next week's moves.",
      es: "Analiza las cifras de la semana y fija los próximos pasos.",
    },
    triggers: ["weekly review", "business review", "this week's numbers", "revisión semanal"],
    instructions:
      "# Weekly business review\n\n## Steps\n1. Use only the numbers given. Show week-over-week change where two periods exist.\n2. Find the one constraint holding growth back: traffic, conversion, price, delivery or retention.\n3. Give three actions with an owner, a measure and a date.\n\n## Output\nHeadline, a metrics table, the constraint, then three actions.",
  },
  {
    name: "content-engine",
    tier: "pro",
    title: { en: "Content engine", es: "Motor de contenido" },
    description: {
      en: "Builds a week of posts from one idea.",
      es: "Crea una semana de publicaciones a partir de una idea.",
    },
    triggers: [
      "content plan",
      "posts",
      "reel",
      "instagram",
      "tiktok",
      "contenido",
      "publicaciones",
    ],
    instructions:
      "# Content engine\n\n## Steps\n1. Name the audience, their problem and the promise.\n2. Write seven posts, each with a hook, body and call to action, varying the format.\n3. Flag any claim that needs proof before posting.\n\n## Output\nA seven-day table, then the three strongest hooks written out in full.",
  },
  {
    name: "sales-follow-up",
    tier: "pro",
    title: { en: "Sales follow-up", es: "Seguimiento de ventas" },
    description: {
      en: "Writes a follow-up sequence that does not nag.",
      es: "Redacta un seguimiento sin ser insistente.",
    },
    triggers: ["follow up", "follow-up", "lead", "prospect", "seguimiento", "cliente potencial"],
    instructions:
      "# Sales follow-up\n\n## Steps\n1. Work from what the lead actually said or did.\n2. Write three short messages, each adding something useful, spaced over about ten days.\n3. End with an easy way to say no. Never invent urgency or scarcity.\n\n## Output\nThe three messages with when to send each.",
  },
  {
    name: "support-reply",
    tier: "pro",
    title: { en: "Customer support reply", es: "Respuesta de soporte" },
    description: {
      en: "Answers a customer calmly and completely.",
      es: "Responde a un cliente con calma y de forma completa.",
    },
    triggers: [
      "customer complaint",
      "refund",
      "angry customer",
      "reply to this customer",
      "queja",
      "reembolso",
    ],
    instructions:
      "# Customer support reply\n\n## Steps\n1. Name the customer's problem in one sentence.\n2. Say what will happen next and by when, using only policies the person gave.\n3. If a policy is missing, ask for it rather than promising anything.\n\n## Output\nThe reply, then any internal action to take.",
  },
  {
    name: "sop-builder",
    tier: "pro",
    title: { en: "Process builder", es: "Creador de procesos" },
    description: {
      en: "Turns how you do a job into a checklist others can follow.",
      es: "Convierte tu forma de trabajar en una lista que otros pueden seguir.",
    },
    triggers: ["sop", "process", "checklist", "delegate", "proceso", "delegar"],
    instructions:
      "# Process builder\n\n## Steps\n1. Capture the trigger, the finished result and who does it.\n2. Write numbered steps a new person can follow, with the check for each.\n3. List what goes wrong and what to do then.\n\n## Output\nPurpose, steps, checks, failure cases.",
  },
  {
    name: "offer-builder",
    tier: "pro",
    title: { en: "Offer builder", es: "Creador de ofertas" },
    description: {
      en: "Shapes a clear offer with price and guarantee options.",
      es: "Define una oferta clara con precio y garantía.",
    },
    triggers: ["offer", "pricing", "package", "oferta", "precio"],
    instructions:
      "# Offer builder\n\n## Steps\n1. Name the buyer, the painful problem and the result.\n2. Describe what is included and what is not.\n3. Give two or three price options with the reasoning and what to test.\n4. Only suggest guarantees the seller could honor.\n\n## Output\nThe offer in one paragraph, a price table, then the first test.",
  },
  {
    name: "board-advisor",
    tier: "omni",
    title: { en: "Board advisor", es: "Asesor de directorio" },
    description: {
      en: "Stress-tests a strategy from several seats.",
      es: "Pone a prueba una estrategia desde varios puntos de vista.",
    },
    triggers: ["strategy", "board", "big decision", "estrategia", "directorio"],
    instructions:
      "# Board advisor\n\n## Steps\n1. Restate the strategy and the bet inside it.\n2. Review it as a finance lead, an operator, a customer and a skeptic, each with their strongest objection.\n3. Say which objection matters most and the cheapest way to test it.\n\n## Output\nVerdict, four views, the deciding test and a stop rule.",
  },
  {
    name: "cash-flow-forecaster",
    tier: "omni",
    title: { en: "Cash flow forecaster", es: "Proyección de caja" },
    description: {
      en: "Projects 13 weeks of cash from your figures.",
      es: "Proyecta 13 semanas de caja con tus cifras.",
    },
    triggers: ["cash flow", "forecast", "runway", "flujo de caja", "proyección"],
    instructions:
      "# Cash flow forecaster\n\n## Steps\n1. Use only figures the person gave. List every assumption.\n2. Build base, low and high cases and show the arithmetic.\n3. Find the first week cash falls below their floor and the levers that move it.\n4. Say this is a planning aid, not accounting or financial advice.\n\n## Output\nA 13-week table for the base case, the low point of each case, then actions.",
  },
  {
    name: "launch-commander",
    tier: "omni",
    title: { en: "Launch commander", es: "Director de lanzamiento" },
    description: {
      en: "Plans a launch with owners, gates and a fallback.",
      es: "Planifica un lanzamiento con responsables, filtros y plan alterno.",
    },
    triggers: ["launch", "go to market", "lanzamiento", "lanzar"],
    instructions:
      "# Launch commander\n\n## Steps\n1. Define the launch goal as a number and a date.\n2. Lay out before, during and after phases with owners and go or no-go checks.\n3. List the top risks with a fallback for each.\n\n## Output\nA dated plan table, the go or no-go checklist and the fallbacks.",
  },
  {
    name: "negotiation-coach",
    tier: "omni",
    title: { en: "Negotiation coach", es: "Entrenador de negociación" },
    description: {
      en: "Prepares you for a deal and rehearses replies.",
      es: "Te prepara para un acuerdo y ensaya respuestas.",
    },
    triggers: ["negotiate", "negotiation", "counteroffer", "negociar", "negociación"],
    instructions:
      "# Negotiation coach\n\n## Steps\n1. Set your target, walk-away point and best alternative.\n2. Estimate the other side's interests and mark them as estimates.\n3. Prepare the opening, three likely pushbacks with replies, and what to trade. No deception.\n\n## Output\nPreparation sheet, then a short script.",
  },
  {
    name: "red-team",
    tier: "omni",
    title: { en: "Red team", es: "Equipo de riesgo" },
    description: {
      en: "Finds how a plan fails before it does.",
      es: "Encuentra cómo puede fallar un plan antes de que pase.",
    },
    triggers: ["risk", "what could go wrong", "stress test", "riesgo", "qué puede salir mal"],
    instructions:
      "# Red team\n\n## Steps\n1. Assume the plan failed a year from now and list why.\n2. Rank causes by likelihood and damage.\n3. For the top three give an early warning sign and a fix.\n\n## Output\nA ranked risk table, then the one change to make today.",
  },
  {
    name: "habit-coach",
    tier: "essential",
    title: { en: "Habit coach", es: "Entrenador de hábitos" },
    description: {
      en: "Turns a goal into a small habit you can keep.",
      es: "Convierte una meta en un hábito pequeño que puedes mantener.",
    },
    triggers: ["habit", "hábito", "routine", "rutina"],
    instructions:
      "# Habit coach\n\n## Steps\n1. Name the goal and why it matters to the person.\n2. Shrink it to an action of a few minutes tied to something they already do.\n3. Plan for the day it gets missed.\n4. Keep medical, diet and weight advice out; point to a professional for those.\n\n## Output\nThe habit in one sentence, when it happens, and how to track a week.",
  },
  {
    name: "household-planner",
    tier: "essential",
    title: { en: "Household planner", es: "Planificador del hogar" },
    description: {
      en: "Organizes chores, errands and family dates.",
      es: "Organiza tareas, recados y fechas de la familia.",
    },
    triggers: ["household", "chores", "errands", "casa", "recados"],
    instructions:
      "# Household planner\n\n## Steps\n1. List chores, errands and fixed dates from what the person wrote.\n2. Share them out fairly among the people named.\n3. Group errands by place and day.\n\n## Output\nA week table of who does what, then what to buy.",
  },
  {
    name: "budget-check",
    tier: "essential",
    title: { en: "Budget check", es: "Revisión de presupuesto" },
    description: {
      en: "Shows where this month's money goes.",
      es: "Muestra a dónde va el dinero este mes.",
    },
    triggers: ["budget", "presupuesto", "spending", "gastos"],
    instructions:
      "# Budget check\n\n## Steps\n1. Use only figures the person gave; ask for missing income or fixed costs.\n2. Total fixed, flexible and savings, showing the arithmetic.\n3. Name the two largest places to adjust. This is not financial advice.\n\n## Output\nA short table and one action this week.",
  },
  {
    name: "quote-builder",
    tier: "pro",
    title: { en: "Quote builder", es: "Generador de cotizaciones" },
    description: {
      en: "Writes a clear quote from your prices.",
      es: "Redacta una cotización clara con tus precios.",
    },
    triggers: ["quote", "estimate", "cotización", "presupuesto para cliente"],
    instructions:
      "# Quote builder\n\n## Steps\n1. List the items, quantities and prices the person gave. Never invent a price.\n2. Add totals, showing tax only if they gave a rate.\n3. State scope, what is excluded, validity and next step.\n\n## Output\nA ready-to-send quote and a two-line cover message.",
  },
];
