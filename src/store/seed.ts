import type {
  ActionApproval,
  ActivityRecord,
  Automation,
  Device,
  IntegrationConnection,
  L,
  MemoryRecord,
  MemorySuggestion,
  Notification,
  ProactiveInsight,
  ProviderConnection,
  RecoveryEvent,
  SpecialistCapability,
  WorkflowExecution,
  WorkspaceItem,
} from "@/domain/types";
import type { AppState } from "./store";

/**
 * Fictional demonstration data. Nothing here comes from a real calendar, inbox,
 * account or AI provider, and the interface says so wherever it is shown.
 */
const b = (en: string, es: string): L => ({ en, es });
export const DEMO_BUSINESS_ID = "biz_northlight";

export const PROVIDERS: ProviderConnection[] = [
  {
    id: "trinity",
    name: "Trinity Managed Intelligence",
    auth: "managed_usage",
    availability: "planned",
    state: "not_connected",
    models: ["Trinity Balanced", "Trinity Deep"],
    explanation: b(
      "Managed usage: Trinity would provide the intelligence and bill usage separately from your license. No credential needed.",
      "Uso gestionado: Trinity aportaría la inteligencia y facturaría el uso aparte de tu licencia. No requiere credencial.",
    ),
  },
  {
    id: "openai",
    name: "OpenAI",
    auth: "api_credential",
    availability: "available",
    state: "not_connected",
    models: ["GPT flagship", "GPT fast"],
    explanation: b(
      "Requires an API credential from an OpenAI developer account. A ChatGPT Plus subscription does not include API access.",
      "Requiere una credencial de API de una cuenta de desarrollador de OpenAI. Una suscripción a ChatGPT Plus no incluye acceso a la API.",
    ),
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    auth: "api_credential",
    availability: "available",
    state: "not_connected",
    models: ["Claude flagship", "Claude fast"],
    explanation: b(
      "Requires an API credential from the Anthropic developer console. A Claude Pro subscription does not include API access.",
      "Requiere una credencial de API de la consola de desarrolladores de Anthropic. Una suscripción a Claude Pro no incluye acceso a la API.",
    ),
  },
  {
    id: "gemini",
    name: "Google Gemini",
    auth: "api_credential",
    availability: "available",
    state: "not_connected",
    models: ["Gemini flagship", "Gemini fast"],
    explanation: b(
      "Requires an API credential from Google AI Studio or Google Cloud. A Gemini consumer subscription does not include API access.",
      "Requiere una credencial de API de Google AI Studio o Google Cloud. Una suscripción de consumo a Gemini no incluye acceso a la API.",
    ),
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    auth: "api_credential",
    availability: "planned",
    state: "not_connected",
    models: ["Router default"],
    explanation: b(
      "Planned. Would require an OpenRouter API credential with its own usage billing.",
      "Previsto. Requeriría una credencial de API de OpenRouter con su propia facturación de uso.",
    ),
  },
  {
    id: "local",
    name: "Compatible local intelligence",
    auth: "local",
    availability: "planned",
    state: "not_connected",
    models: ["Local model"],
    explanation: b(
      "Planned. Would run on hardware you control, with no credential and no cloud usage.",
      "Previsto. Funcionaría en equipos que tú controlas, sin credencial ni uso en la nube.",
    ),
  },
  {
    id: "other",
    name: "Additional authorized providers",
    auth: "official_authorization",
    availability: "planned",
    state: "not_connected",
    models: ["Provider default"],
    explanation: b(
      "Planned. Each provider would be connected only through its official authorization.",
      "Previsto. Cada proveedor se conectaría solo mediante su autorización oficial.",
    ),
  },
];

const oauth = b("Official account authorization", "Autorización oficial de la cuenta");
const planned = b(
  "Not yet available — platform support to be verified",
  "Aún no disponible — compatibilidad por verificar",
);

export const INTEGRATIONS: IntegrationConnection[] = [
  {
    id: "gcal",
    name: "Google Calendar",
    category: "productivity",
    auth: oauth,
    minTier: "essential",
    state: "disconnected",
    lastSync: null,
    permissions: b(
      "Read your events and, with approval, create or move them.",
      "Leer tus eventos y, con aprobación, crearlos o moverlos.",
    ),
    capabilities: [
      b("Daily agenda", "Agenda diaria"),
      b("Meeting preparation", "Preparación de reuniones"),
      b("Scheduling suggestions", "Sugerencias de horario"),
    ],
  },
  {
    id: "gmail",
    name: "Gmail",
    category: "productivity",
    auth: oauth,
    minTier: "essential",
    state: "disconnected",
    lastSync: null,
    permissions: b(
      "Read message summaries. Sending always asks for your approval.",
      "Leer resúmenes de mensajes. Enviar siempre pide tu aprobación.",
    ),
    capabilities: [
      b("Inbox summaries", "Resúmenes de bandeja"),
      b("Reply drafts", "Borradores de respuesta"),
    ],
  },
  {
    id: "gdrive",
    name: "Google Drive",
    category: "productivity",
    auth: oauth,
    minTier: "pro",
    state: "disconnected",
    lastSync: null,
    permissions: b(
      "Read the files and folders you choose.",
      "Leer los archivos y carpetas que elijas.",
    ),
    capabilities: [b("Document search", "Búsqueda de documentos"), b("Summaries", "Resúmenes")],
  },
  {
    id: "outlook",
    name: "Microsoft Outlook",
    category: "productivity",
    auth: oauth,
    minTier: "pro",
    state: "disconnected",
    lastSync: null,
    permissions: b(
      "Read message summaries. Sending always asks for your approval.",
      "Leer resúmenes de mensajes. Enviar siempre pide tu aprobación.",
    ),
    capabilities: [
      b("Inbox summaries", "Resúmenes de bandeja"),
      b("Reply drafts", "Borradores de respuesta"),
    ],
  },
  {
    id: "mscal",
    name: "Microsoft Calendar",
    category: "productivity",
    auth: oauth,
    minTier: "pro",
    state: "disconnected",
    lastSync: null,
    permissions: b(
      "Read your events and, with approval, create or move them.",
      "Leer tus eventos y, con aprobación, crearlos o moverlos.",
    ),
    capabilities: [
      b("Daily agenda", "Agenda diaria"),
      b("Scheduling suggestions", "Sugerencias de horario"),
    ],
  },
  {
    id: "telegram",
    name: "Telegram",
    category: "communication",
    auth: b("Bot authorization you create", "Autorización de un bot que tú creas"),
    minTier: "pro",
    state: "disconnected",
    lastSync: null,
    permissions: b(
      "Send you briefings and receive your requests in one chat.",
      "Enviarte informes y recibir tus peticiones en un chat.",
    ),
    capabilities: [
      b("Briefings by message", "Informes por mensaje"),
      b("Quick requests", "Peticiones rápidas"),
    ],
  },
  {
    id: "slack",
    name: "Business messaging",
    category: "communication",
    auth: oauth,
    minTier: "pro",
    state: "planned",
    lastSync: null,
    permissions: b(
      "Read the channels you choose. Posting always asks for approval.",
      "Leer los canales que elijas. Publicar siempre pide aprobación.",
    ),
    capabilities: [b("Channel summaries", "Resúmenes de canales")],
  },
  {
    id: "crm",
    name: "CRM systems",
    category: "business",
    auth: oauth,
    minTier: "pro",
    state: "planned",
    lastSync: null,
    permissions: b(
      "Read customers and opportunities for the selected business only.",
      "Leer clientes y oportunidades solo del negocio seleccionado.",
    ),
    capabilities: [
      b("Customer briefings", "Informes de clientes"),
      b("Follow-up reminders", "Recordatorios de seguimiento"),
    ],
  },
  {
    id: "pm",
    name: "Project management",
    category: "business",
    auth: oauth,
    minTier: "pro",
    state: "planned",
    lastSync: null,
    permissions: b(
      "Read projects and tasks for the selected business only.",
      "Leer proyectos y tareas solo del negocio seleccionado.",
    ),
    capabilities: [b("Project status", "Estado de proyectos")],
  },
  {
    id: "automation",
    name: "Business automation services",
    category: "business",
    auth: oauth,
    minTier: "omni",
    state: "planned",
    lastSync: null,
    permissions: b(
      "Start the workflows you explicitly authorize.",
      "Iniciar los flujos que autorices expresamente.",
    ),
    capabilities: [b("Workflow triggers", "Activadores de flujos")],
  },
  {
    id: "payments",
    name: "Payment and financial information",
    category: "business",
    auth: b(
      "Official read-only authorization, where supported",
      "Autorización oficial de solo lectura, donde exista",
    ),
    minTier: "omni",
    state: "planned",
    lastSync: null,
    permissions: b(
      "Read-only summaries. Trinity never moves money without your approval.",
      "Resúmenes de solo lectura. Trinity nunca mueve dinero sin tu aprobación.",
    ),
    capabilities: [b("Revenue summaries", "Resúmenes de ingresos")],
  },
  {
    id: "android",
    name: "Android capabilities",
    category: "device",
    auth: planned,
    minTier: "essential",
    state: "planned",
    lastSync: null,
    permissions: b(
      "Each device permission is optional and requested individually.",
      "Cada permiso del dispositivo es opcional y se pide por separado.",
    ),
    capabilities: [
      b("Notifications", "Notificaciones"),
      b("Share to Trinity", "Compartir con Trinity"),
    ],
  },
  {
    id: "ios",
    name: "iPhone capabilities",
    category: "device",
    auth: planned,
    minTier: "essential",
    state: "planned",
    lastSync: null,
    permissions: b(
      "Each device permission is optional and requested individually.",
      "Cada permiso del dispositivo es opcional y se pide por separado.",
    ),
    capabilities: [b("Notifications", "Notificaciones"), b("Shortcuts", "Atajos")],
  },
  {
    id: "home",
    name: "Smart-home integrations",
    category: "device",
    auth: planned,
    minTier: "omni",
    state: "planned",
    lastSync: null,
    permissions: b(
      "Control only the devices and scenes you select.",
      "Controlar solo los dispositivos y escenas que selecciones.",
    ),
    capabilities: [b("Scenes and routines", "Escenas y rutinas")],
  },
];

const cap = (
  id: string,
  minTier: SpecialistCapability["minTier"],
  name: L,
  description: L,
  skills: L[],
  permissions: L[],
  availability: SpecialistCapability["availability"] = "available",
): SpecialistCapability => ({ id, minTier, name, description, skills, permissions, availability });
const pNone = [b("No extra permissions", "Sin permisos adicionales")];
const pCal = [b("Calendar (read)", "Calendario (lectura)")];
const pMem = [b("Personal memory", "Memoria personal")];
const pBiz = [b("Selected business workspace", "Espacio del negocio seleccionado")];

export const CAPABILITIES: SpecialistCapability[] = [
  cap(
    "chief",
    "essential",
    b("Personal Chief of Staff", "Jefe de Gabinete personal"),
    b(
      "Keeps your priorities in order and prepares your day.",
      "Mantiene tus prioridades en orden y prepara tu día.",
    ),
    [b("Daily planning", "Planificación diaria"), b("Prioritization", "Priorización")],
    pMem,
  ),
  cap(
    "exec",
    "essential",
    b("Executive Assistant", "Asistente ejecutivo"),
    b("Prepares meetings, drafts and reminders.", "Prepara reuniones, borradores y recordatorios."),
    [b("Drafting", "Redacción"), b("Scheduling", "Agenda")],
    pCal,
  ),
  cap(
    "productivity",
    "essential",
    b("Productivity Specialist", "Especialista en productividad"),
    b(
      "Turns goals into tasks, routines and focus time.",
      "Convierte objetivos en tareas, rutinas y tiempo de enfoque.",
    ),
    [b("Routines", "Rutinas"), b("Task breakdown", "Desglose de tareas")],
    pNone,
  ),
  cap(
    "knowledge",
    "essential",
    b("Knowledge Specialist", "Especialista en conocimiento"),
    b(
      "Finds what you already told Trinity and keeps it current.",
      "Encuentra lo que ya le dijiste a Trinity y lo mantiene al día.",
    ),
    [b("Memory search", "Búsqueda en memoria")],
    pMem,
  ),
  cap(
    "security",
    "essential",
    b("Security Guardian", "Guardián de seguridad"),
    b(
      "Checks every action against your permissions before it runs.",
      "Comprueba cada acción con tus permisos antes de ejecutarla.",
    ),
    [
      b("Permission checks", "Comprobación de permisos"),
      b("Approval routing", "Gestión de aprobaciones"),
    ],
    pNone,
  ),
  cap(
    "research",
    "pro",
    b("Research Specialist", "Especialista en investigación"),
    b(
      "Gathers sources and summarizes findings with citations.",
      "Reúne fuentes y resume hallazgos con citas.",
    ),
    [b("Source gathering", "Recopilación de fuentes"), b("Summaries", "Resúmenes")],
    [b("Web access", "Acceso web")],
  ),
  cap(
    "creative",
    "pro",
    b("Creative Specialist", "Especialista creativo"),
    b(
      "Develops ideas, names, outlines and drafts.",
      "Desarrolla ideas, nombres, esquemas y borradores.",
    ),
    [b("Ideation", "Ideación"), b("Writing", "Escritura")],
    pNone,
  ),
  cap(
    "coach",
    "pro",
    b("Learning Coach", "Coach de aprendizaje"),
    b(
      "Builds study plans and keeps you accountable.",
      "Crea planes de estudio y te ayuda a cumplirlos.",
    ),
    [b("Study plans", "Planes de estudio"), b("Practice", "Práctica")],
    pMem,
  ),
  cap(
    "automation",
    "pro",
    b("Automation Engineer", "Ingeniero de automatización"),
    b(
      "Designs and maintains your routines and workflows.",
      "Diseña y mantiene tus rutinas y flujos.",
    ),
    [b("Workflow design", "Diseño de flujos"), b("Testing", "Pruebas")],
    [b("Automations", "Automatizaciones")],
  ),
  cap(
    "recovery",
    "pro",
    b("Recovery Specialist", "Especialista en recuperación"),
    b(
      "Retries, resumes or safely pauses work that failed.",
      "Reintenta, reanuda o pausa con seguridad lo que falló.",
    ),
    [b("Retries", "Reintentos"), b("Safe suspension", "Suspensión segura")],
    pNone,
  ),
  cap(
    "strategist",
    "omni",
    b("Business Strategist", "Estratega de negocio"),
    b(
      "Reviews goals, KPIs and opportunities for a business.",
      "Revisa objetivos, KPI y oportunidades de un negocio.",
    ),
    [b("Strategy reviews", "Revisiones estratégicas"), b("KPI analysis", "Análisis de KPI")],
    pBiz,
  ),
  cap(
    "travel",
    "omni",
    b("Travel Concierge", "Conserje de viajes"),
    b(
      "Plans itineraries. Bookings always need your approval.",
      "Planifica itinerarios. Las reservas siempre requieren tu aprobación.",
    ),
    [b("Itineraries", "Itinerarios")],
    pCal,
    "planned",
  ),
  cap(
    "finance",
    "omni",
    b("Financial Organizer", "Organizador financiero"),
    b(
      "Organizes budgets and due dates. It never moves money.",
      "Organiza presupuestos y vencimientos. Nunca mueve dinero.",
    ),
    [b("Budget organization", "Organización de presupuestos")],
    [b("Financial notes you add", "Notas financieras que añadas")],
  ),
  cap(
    "relationship",
    "omni",
    b("Relationship Assistant", "Asistente de relaciones"),
    b(
      "Remembers important people and dates you choose to share.",
      "Recuerda personas y fechas importantes que decidas compartir.",
    ),
    [b("Important dates", "Fechas importantes"), b("Follow-ups", "Seguimientos")],
    [b("Relationship memory", "Memoria de relaciones")],
  ),
  cap(
    "supervisor",
    "omni",
    b("Intelligence Supervisor", "Supervisor de inteligencia"),
    b(
      "Coordinates the other capabilities and verifies their output.",
      "Coordina las demás capacidades y verifica sus resultados.",
    ),
    [b("Orchestration", "Orquestación"), b("Output verification", "Verificación de resultados")],
    pNone,
  ),
];

export const AUTOMATION_TEMPLATES: { id: string; name: L; prompt: L }[] = [
  {
    id: "tpl_morning",
    name: b("Morning briefing", "Informe matutino"),
    prompt: b(
      "Every weekday at 7 AM, review my calendar, summarize my important emails and prepare my top three priorities.",
      "Cada día laborable a las 7, revisa mi calendario, resume mis correos importantes y prepara mis tres prioridades.",
    ),
  },
  {
    id: "tpl_weekly",
    name: b("Weekly planning", "Planificación semanal"),
    prompt: b(
      "Every Sunday at 6 PM, review my goals and prepare a plan for the week.",
      "Cada domingo a las 18, revisa mis objetivos y prepara un plan para la semana.",
    ),
  },
  {
    id: "tpl_followup",
    name: b("Customer follow-ups", "Seguimiento de clientes"),
    prompt: b(
      "Every Friday at 3 PM, list customers without a reply and draft a follow-up for each.",
      "Cada viernes a las 15, enumera los clientes sin respuesta y redacta un seguimiento para cada uno.",
    ),
  },
  {
    id: "tpl_evening",
    name: b("Evening wind-down", "Cierre del día"),
    prompt: b(
      "Every day at 9 PM, summarize what I completed and remind me of tomorrow's first task.",
      "Cada día a las 21, resume lo que completé y recuérdame la primera tarea de mañana.",
    ),
  },
  {
    id: "tpl_docs",
    name: b("Document digest", "Resumen de documentos"),
    prompt: b(
      "Every Monday at 8 AM, summarize the documents I added last week.",
      "Cada lunes a las 8, resume los documentos que añadí la semana pasada.",
    ),
  },
];

export function createSeed(now: string): AppState {
  const base = new Date(now).getTime();
  const at = (hours: number) => new Date(base + hours * 3600000).toISOString();
  const P = "personal";
  const B = DEMO_BUSINESS_ID;
  let n = 0;
  const item = (
    scope: string,
    category: string,
    title: L,
    extra: Partial<WorkspaceItem> = {},
  ): WorkspaceItem => ({
    id: `it_${(n += 1)}`,
    scope,
    category,
    title,
    status: "open",
    order: n,
    ...extra,
  });

  const items: WorkspaceItem[] = [
    item(P, "goals", b("Run a 10K by spring", "Correr 10 km en primavera"), {
      progress: 40,
      detail: b("Three runs a week", "Tres carreras por semana"),
    }),
    item(P, "goals", b("Read twelve books this year", "Leer doce libros este año"), {
      progress: 25,
    }),
    item(P, "habits", b("Morning stretch", "Estiramiento matutino"), {
      detail: b("Daily, 10 minutes", "Diario, 10 minutos"),
    }),
    item(P, "habits", b("Plan tomorrow before 9 PM", "Planificar mañana antes de las 21"), {
      detail: b("Daily", "Diario"),
    }),
    item(P, "calendar", b("Dentist check-up", "Revisión dental"), { date: at(26) }),
    item(P, "calendar", b("Dinner with friends", "Cena con amigos"), { date: at(54) }),
    item(P, "tasks", b("Renew passport", "Renovar el pasaporte"), { date: at(120) }),
    item(P, "tasks", b("Book the car service", "Reservar la revisión del coche"), { date: at(30) }),
    item(P, "tasks", b("Send photos to family", "Enviar fotos a la familia"), { status: "done" }),
    item(P, "projects", b("Home office refresh", "Renovar el despacho de casa"), { progress: 60 }),
    item(P, "relationships", b("Call Mum on Sundays", "Llamar a mamá los domingos")),
    item(P, "dates", b("Anniversary", "Aniversario"), { date: at(24 * 21) }),
    item(P, "travel", b("Lisbon long weekend", "Fin de semana largo en Lisboa"), {
      detail: b("Draft itinerary, nothing booked", "Itinerario en borrador, nada reservado"),
      date: at(24 * 40),
    }),
    item(P, "learning", b("Conversational Italian", "Italiano conversacional"), { progress: 15 }),
    item(P, "documents", b("Insurance policy summary", "Resumen de la póliza de seguro")),
    item(P, "finances", b("Monthly budget review", "Revisión del presupuesto mensual"), {
      date: at(24 * 6),
    }),
    item(P, "notes", b("Gift ideas", "Ideas de regalos"), {
      detail: b("Ceramics class, hiking boots", "Clase de cerámica, botas de montaña"),
    }),
    item(B, "projects", b("Spring collection launch", "Lanzamiento de la colección de primavera"), {
      progress: 55,
    }),
    item(B, "projects", b("Website refresh", "Renovación del sitio web"), { progress: 20 }),
    item(B, "goals", b("Reach 500 repeat customers", "Llegar a 500 clientes recurrentes"), {
      progress: 62,
    }),
    item(B, "kpis", b("Monthly revenue", "Ingresos mensuales"), {
      value: "$18,400",
      detail: b("Sample figure", "Cifra de ejemplo"),
    }),
    item(B, "kpis", b("Repeat purchase rate", "Tasa de recompra"), {
      value: "31%",
      detail: b("Sample figure", "Cifra de ejemplo"),
    }),
    item(B, "kpis", b("Average order value", "Valor medio de pedido"), {
      value: "$64",
      detail: b("Sample figure", "Cifra de ejemplo"),
    }),
    item(B, "customers", b("Harbor Café", "Café del Puerto"), {
      detail: b("Wholesale, monthly order", "Mayorista, pedido mensual"),
    }),
    item(B, "customers", b("Atelier Nine", "Atelier Nueve"), {
      detail: b("Asked for a custom quote", "Pidió un presupuesto a medida"),
    }),
    item(B, "opportunities", b("Pop-up at the design fair", "Puesto en la feria de diseño"), {
      detail: b("Application closes soon", "La inscripción cierra pronto"),
      date: at(24 * 9),
    }),
    item(B, "tasks", b("Approve packaging proofs", "Aprobar pruebas de embalaje"), {
      date: at(20),
    }),
    item(
      B,
      "tasks",
      b("Reply to Atelier Nine quote", "Responder al presupuesto de Atelier Nueve"),
      { date: at(44) },
    ),
    item(B, "meetings", b("Weekly team sync", "Reunión semanal del equipo"), { date: at(28) }),
    item(
      B,
      "communications",
      b("Supplier price update", "Actualización de precios del proveedor"),
      { detail: b("Needs a reply", "Necesita respuesta") },
    ),
    item(B, "documents", b("Brand guidelines", "Guía de marca")),
    item(
      B,
      "marketing",
      b("Spring launch campaign plan", "Plan de campaña del lanzamiento de primavera"),
      { progress: 35 },
    ),
    item(
      B,
      "recommendations",
      b("Bundle best sellers for wholesale", "Agrupar los más vendidos para mayoristas"),
      { detail: b("Sample recommendation", "Recomendación de ejemplo") },
    ),
    item(
      B,
      "workflows",
      b("New order → thank-you note draft", "Nuevo pedido → borrador de nota de agradecimiento"),
    ),
    item(B, "briefings", b("Monday business briefing", "Informe de negocio del lunes"), {
      detail: b("Sample briefing", "Informe de ejemplo"),
    }),
  ];

  const told = b("You told Trinity during setup", "Se lo dijiste a Trinity en la configuración");
  const mem = (
    id: string,
    category: MemoryRecord["category"],
    status: MemoryRecord["status"],
    confidence: MemoryRecord["confidence"],
    content: L,
    source: L,
    hours: number,
    scope = P,
  ): MemoryRecord => ({
    id,
    category,
    status,
    confidence,
    content,
    source,
    updatedAt: at(hours),
    scope,
    archived: false,
    provenance:
      status === "inferred" ? "inferred" : source === told ? "user_supplied" : "confirmed_fact",
    sensitive: category === "relationship",
    consent: status === "inferred" ? "pending" : "explicit",
    retention: category === "episodic" ? "review_yearly" : "until_deleted",
    reviewedAt: status === "inferred" ? null : at(hours),
  });
  const noticed = b(
    "Noticed across sample conversations",
    "Observado en conversaciones de ejemplo",
  );
  const memories: MemoryRecord[] = [
    mem(
      "m1",
      "identity",
      "confirmed",
      "high",
      b(
        "Works in a creative field and runs a small studio.",
        "Trabaja en un ámbito creativo y dirige un pequeño estudio.",
      ),
      told,
      -72,
    ),
    mem(
      "m2",
      "preference",
      "confirmed",
      "high",
      b(
        "Prefers meetings between 10:00 and 15:00.",
        "Prefiere reuniones entre las 10:00 y las 15:00.",
      ),
      told,
      -48,
    ),
    mem(
      "m3",
      "preference",
      "inferred",
      "medium",
      b(
        "Seems to prefer concise updates over long explanations.",
        "Parece preferir actualizaciones concisas a explicaciones largas.",
      ),
      noticed,
      -20,
    ),
    mem(
      "m4",
      "relationship",
      "confirmed",
      "high",
      b("Calls Mum on Sundays.", "Llama a mamá los domingos."),
      told,
      -90,
    ),
    mem(
      "m5",
      "episodic",
      "inferred",
      "low",
      b(
        "Mentioned feeling short on time last week.",
        "Mencionó ir justo de tiempo la semana pasada.",
      ),
      noticed,
      -160,
    ),
    mem(
      "m6",
      "procedural",
      "confirmed",
      "high",
      b("Plans the next day before 9 PM.", "Planifica el día siguiente antes de las 21."),
      told,
      -24 * 200,
    ),
    mem(
      "m7",
      "goal",
      "confirmed",
      "high",
      b("Wants to run a 10K by spring.", "Quiere correr 10 km en primavera."),
      told,
      -100,
    ),
    mem(
      "m8",
      "feedback",
      "confirmed",
      "high",
      b(
        "Rejected a suggestion to schedule calls before 9 AM.",
        "Rechazó una sugerencia de programar llamadas antes de las 9.",
      ),
      b("Your response to a suggestion", "Tu respuesta a una sugerencia"),
      -10,
    ),
    mem(
      "m9",
      "business",
      "confirmed",
      "high",
      b(
        "The spring collection launch is the top priority this quarter.",
        "El lanzamiento de la colección de primavera es la prioridad del trimestre.",
      ),
      told,
      -60,
      B,
    ),
    mem(
      "m10",
      "business",
      "inferred",
      "medium",
      b(
        "Wholesale customers appear to order at the start of each month.",
        "Los clientes mayoristas parecen pedir a principios de mes.",
      ),
      noticed,
      -36,
      B,
    ),
  ];

  const memorySuggestions: MemorySuggestion[] = [
    {
      id: "s1",
      category: "procedural",
      scope: P,
      createdAt: at(-3),
      content: b(
        "You like a weekly planning session on Sunday evening.",
        "Te gusta una sesión de planificación semanal el domingo por la tarde.",
      ),
      reason: b(
        "You planned on the last three Sundays in the sample data.",
        "Planificaste los tres últimos domingos en los datos de ejemplo.",
      ),
    },
    {
      id: "s2",
      category: "preference",
      scope: P,
      createdAt: at(-8),
      content: b(
        "You prefer reminders the evening before, not the same morning.",
        "Prefieres recordatorios la tarde anterior, no la misma mañana.",
      ),
      reason: b(
        "Morning reminders were postponed more often.",
        "Los recordatorios matutinos se pospusieron más veces.",
      ),
    },
    {
      id: "s3",
      category: "business",
      scope: B,
      createdAt: at(-5),
      content: b(
        "Quotes should be answered within two working days.",
        "Los presupuestos deben responderse en dos días laborables.",
      ),
      reason: b(
        "You marked late quote replies as a problem.",
        "Marcaste como problema las respuestas tardías a presupuestos.",
      ),
    },
  ];

  const insights: ProactiveInsight[] = [
    {
      id: "i1",
      scope: P,
      category: "unfinished",
      urgency: "normal",
      snoozedUntil: null,
      status: "new",
      confidence: "medium",
      approvalRequired: false,
      noticed: b(
        "Two tasks are due within the next two days.",
        "Dos tareas vencen en los próximos dos días.",
      ),
      why: b(
        "Both need a phone call during business hours.",
        "Ambas requieren una llamada en horario laboral.",
      ),
      whyNow: b(
        "Tomorrow morning has no appointments in your sample agenda.",
        "Mañana por la mañana no hay citas en tu agenda de ejemplo.",
      ),
      action: b(
        "Block 30 minutes tomorrow at 10:00 for both calls.",
        "Reservar 30 minutos mañana a las 10:00 para ambas llamadas.",
      ),
      benefit: b(
        "Both tasks closed before they become urgent.",
        "Ambas tareas cerradas antes de volverse urgentes.",
      ),
    },
    {
      id: "i2",
      scope: P,
      category: "responsibility",
      urgency: "high",
      snoozedUntil: null,
      status: "new",
      confidence: "high",
      approvalRequired: true,
      noticed: b(
        "Your anniversary is three weeks away.",
        "Tu aniversario es dentro de tres semanas.",
      ),
      why: b(
        "You said you like to plan it in advance.",
        "Dijiste que te gusta planificarlo con antelación.",
      ),
      whyNow: b(
        "Popular restaurants fill up about two weeks ahead.",
        "Los restaurantes populares se llenan con unas dos semanas de antelación.",
      ),
      action: b(
        "Prepare three dinner options for you to choose from.",
        "Preparar tres opciones de cena para que elijas.",
      ),
      benefit: b(
        "A reservation chosen by you, with time to spare.",
        "Una reserva elegida por ti, con margen de tiempo.",
      ),
    },
    {
      id: "i3",
      scope: B,
      category: "communication",
      urgency: "high",
      snoozedUntil: null,
      status: "new",
      confidence: "medium",
      approvalRequired: true,
      noticed: b(
        "Atelier Nine's quote request has no reply yet.",
        "La solicitud de presupuesto de Atelier Nueve sigue sin respuesta.",
      ),
      why: b(
        "Custom quotes are your highest-value orders.",
        "Los presupuestos a medida son tus pedidos de mayor valor.",
      ),
      whyNow: b("It was received two working days ago.", "Se recibió hace dos días laborables."),
      action: b(
        "Draft a reply for you to review and send.",
        "Redactar una respuesta para que la revises y envíes.",
      ),
      benefit: b(
        "A faster answer for a promising customer.",
        "Una respuesta más rápida para un cliente prometedor.",
      ),
    },
    {
      id: "i4",
      scope: B,
      category: "opportunity",
      urgency: "low",
      snoozedUntil: null,
      status: "new",
      confidence: "low",
      approvalRequired: false,
      noticed: b(
        "The design fair application closes in nine days.",
        "La inscripción a la feria de diseño cierra en nueve días.",
      ),
      why: b(
        "It matches your goal of reaching repeat customers.",
        "Encaja con tu objetivo de conseguir clientes recurrentes.",
      ),
      whyNow: b(
        "Applications take about a week to prepare.",
        "Preparar la inscripción lleva alrededor de una semana.",
      ),
      action: b(
        "Add an application checklist to your tasks.",
        "Añadir una lista de inscripción a tus tareas.",
      ),
      benefit: b(
        "A decision made on time instead of by default.",
        "Una decisión tomada a tiempo y no por omisión.",
      ),
    },
    {
      id: "i5",
      scope: P,
      category: "goal",
      urgency: "normal",
      snoozedUntil: null,
      status: "new",
      confidence: "medium",
      approvalRequired: false,
      noticed: b(
        "Your 10K goal has not moved in two weeks.",
        "Tu objetivo de 10 km no avanza desde hace dos semanas.",
      ),
      why: b("You set spring as the finish line.", "Fijaste la primavera como meta."),
      whyNow: b(
        "Three runs a week keeps the plan on track.",
        "Tres carreras por semana mantienen el plan al día.",
      ),
      action: b(
        "Add three run sessions to this week's tasks.",
        "Añadir tres sesiones de carrera a las tareas de esta semana.",
      ),
      benefit: b("Progress you can see by Sunday.", "Un progreso visible el domingo."),
    },
    {
      id: "i6",
      scope: P,
      category: "integration",
      urgency: "low",
      snoozedUntil: null,
      status: "new",
      confidence: "high",
      approvalRequired: false,
      noticed: b("No calendar is connected.", "No hay ningún calendario conectado."),
      why: b(
        "Your briefing is built only from items stored in Trinity.",
        "Tu informe se crea solo con lo guardado en Trinity.",
      ),
      whyNow: b(
        "You have appointments this week in the sample agenda.",
        "Tienes citas esta semana en la agenda de ejemplo.",
      ),
      action: b(
        "Add a task to review your connections.",
        "Añadir una tarea para revisar tus conexiones.",
      ),
      benefit: b(
        "A briefing that matches your real week.",
        "Un informe que refleje tu semana real.",
      ),
    },
  ];

  const auto = (
    id: string,
    scope: string,
    enabled: boolean,
    name: string,
    prompt: string,
    trigger: string,
    integrations: string[],
    steps: string[],
    outputs: string[],
    approvals: string[] = [],
  ): Automation => ({
    id,
    scope,
    enabled,
    name,
    prompt,
    recurring: true,
    trigger,
    schedule: trigger,
    integrations,
    steps,
    outputs,
    approvals,
    conditions: [
      "Does not run while the emergency pause is on",
      "Skips notifications during quiet hours",
    ],
    permissions: [
      ...integrations.map((i) => `Read ${i.toLowerCase()}`),
      "Create notes and tasks inside Trinity",
      ...(approvals.length ? ["Act on your behalf — asks for approval every time"] : []),
    ],
    estimatedUsage: `${steps.length} assistant steps per run. Usage is not measured in the demonstration.`,
    errorHandling:
      "Retries up to 3 times with increasing delays, then pauses safely and notifies you.",
  });
  const automations: Automation[] = [
    auto(
      "a1",
      P,
      true,
      "Morning briefing",
      "Every weekday at 7 AM, review my calendar, summarize my important emails and prepare my top three priorities.",
      "Every weekday at 07:00",
      ["Calendar", "Email"],
      ["Review my calendar", "Summarize my important emails", "Prepare my top three priorities"],
      ["Written summary", "Priority list"],
    ),
    auto(
      "a2",
      P,
      true,
      "Weekly planning",
      "Every Sunday at 6 PM, review my goals and prepare a plan for the week.",
      "Every Sunday at 18:00",
      ["Tasks"],
      ["Review my goals", "Prepare a plan for the week"],
      ["Result note in Actions"],
    ),
    auto(
      "a3",
      B,
      false,
      "Customer follow-ups",
      "Every Friday at 3 PM, list customers without a reply and send a follow-up to each.",
      "Every Friday at 15:00",
      ["CRM", "Email"],
      ["List customers without a reply", "Send a follow-up to each"],
      ["Result note in Actions"],
      ["Send a follow-up to each"],
    ),
  ];

  const ex = (
    id: string,
    status: WorkflowExecution["status"],
    scope: string,
    hours: number,
    automationId: string | null,
    title: L,
    detail: L,
  ): WorkflowExecution => ({
    id,
    status,
    scope,
    at: at(hours),
    automationId,
    title,
    detail,
    simulated: true,
  });
  const executions: WorkflowExecution[] = [
    ex(
      "e1",
      "active",
      P,
      -0.2,
      null,
      b("Organizing this week's tasks", "Organizando las tareas de la semana"),
      b("Sorting sample tasks by due date.", "Ordenando tareas de ejemplo por fecha."),
    ),
    ex(
      "e2",
      "scheduled",
      P,
      15,
      "a1",
      b("Morning briefing", "Informe matutino"),
      b("Next sample run.", "Próxima ejecución de ejemplo."),
    ),
    ex(
      "e3",
      "scheduled",
      P,
      60,
      "a2",
      b("Weekly planning", "Planificación semanal"),
      b("Next sample run.", "Próxima ejecución de ejemplo."),
    ),
    ex(
      "e4",
      "completed",
      P,
      -9,
      "a1",
      b("Morning briefing", "Informe matutino"),
      b(
        "Sample run: three priorities prepared.",
        "Ejecución de ejemplo: tres prioridades preparadas.",
      ),
    ),
    ex(
      "e5",
      "completed",
      B,
      -28,
      null,
      b("Packaging proof checklist", "Lista de pruebas de embalaje"),
      b("Sample run: checklist added to tasks.", "Ejecución de ejemplo: lista añadida a tareas."),
    ),
    ex(
      "e6",
      "failed",
      P,
      -30,
      null,
      b("Calendar review", "Revisión del calendario"),
      b(
        "Sample failure: the calendar is not connected.",
        "Fallo de ejemplo: el calendario no está conectado.",
      ),
    ),
    ex(
      "e7",
      "paused",
      B,
      -50,
      "a3",
      b("Customer follow-ups", "Seguimiento de clientes"),
      b("Paused until you enable this routine.", "En pausa hasta que actives esta rutina."),
    ),
  ];

  const approvals: ActionApproval[] = [
    {
      id: "ap1",
      kind: "message",
      scope: B,
      status: "pending",
      createdAt: at(-2),
      reversible: false,
      title: b(
        "Send the quote reply to Atelier Nine",
        "Enviar la respuesta del presupuesto a Atelier Nueve",
      ),
      destination: b("Email to studio@ateliernine.example", "Correo a studio@ateliernine.example"),
      shared: b(
        "The drafted reply and the quoted price.",
        "La respuesta redactada y el precio presupuestado.",
      ),
      consequences: b(
        "The customer receives a price you would be expected to honour.",
        "El cliente recibe un precio que se espera que mantengas.",
      ),
    },
    {
      id: "ap2",
      kind: "purchase",
      scope: P,
      status: "pending",
      createdAt: at(-5),
      reversible: true,
      title: b(
        "Reserve a table for the anniversary dinner",
        "Reservar mesa para la cena de aniversario",
      ),
      destination: b("Restaurant booking page", "Página de reservas del restaurante"),
      shared: b(
        "Your name, party size and phone number.",
        "Tu nombre, número de comensales y teléfono.",
      ),
      consequences: b(
        "A deposit may be charged. Free cancellation up to 48 hours before.",
        "Puede cobrarse un depósito. Cancelación gratuita hasta 48 horas antes.",
      ),
    },
    {
      id: "ap3",
      kind: "organize",
      scope: P,
      status: "pending",
      createdAt: at(-1),
      reversible: true,
      title: b(
        "Block 30 minutes tomorrow at 10:00 for two calls",
        "Reservar 30 minutos mañana a las 10:00 para dos llamadas",
      ),
      destination: b("Your Trinity agenda", "Tu agenda de Trinity"),
      shared: b("Nothing leaves Trinity.", "Nada sale de Trinity."),
      consequences: b(
        "A new entry appears in your personal calendar list.",
        "Aparece una nueva entrada en tu lista de calendario personal.",
      ),
    },
  ];

  const notifications: Notification[] = [
    {
      id: "n1",
      kind: "approval",
      read: false,
      createdAt: at(-1),
      to: "/actions",
      title: b("3 actions are waiting for your approval", "3 acciones esperan tu aprobación"),
      body: b("Nothing runs until you decide.", "Nada se ejecuta hasta que decidas."),
    },
    {
      id: "n2",
      kind: "insight",
      read: false,
      createdAt: at(-3),
      to: "/today",
      title: b("New suggestion for tomorrow morning", "Nueva sugerencia para mañana por la mañana"),
      body: b(
        "Two tasks could be closed with one 30-minute block.",
        "Dos tareas podrían cerrarse con un bloque de 30 minutos.",
      ),
    },
    {
      id: "n3",
      kind: "health",
      read: false,
      createdAt: at(-6),
      to: "/health",
      title: b("Calendar is not connected", "El calendario no está conectado"),
      body: b(
        "Your other assistant capabilities remain available.",
        "El resto de capacidades del asistente sigue disponible.",
      ),
    },
    {
      id: "n4",
      kind: "routine",
      read: true,
      createdAt: at(-9),
      to: "/actions",
      title: b("Morning briefing sample is ready", "El informe matutino de ejemplo está listo"),
      body: b("Three priorities prepared.", "Tres prioridades preparadas."),
    },
  ];

  const devices: Device[] = [
    { id: "d1", name: "This browser", platform: "web", lastActive: at(0), current: true },
    {
      id: "d2",
      name: "Sample Android phone",
      platform: "android",
      lastActive: at(-20),
      current: false,
    },
    { id: "d3", name: "Sample laptop", platform: "desktop", lastActive: at(-70), current: false },
  ];

  const recoveryEvents: RecoveryEvent[] = [
    {
      id: "r1",
      retries: 0,
      actionId: null,
      status: "needs_customer",
      at: at(-6),
      simulated: true,
      title: b(
        "Calendar connection needs to be renewed",
        "Hay que renovar la conexión del calendario",
      ),
      explanation: b(
        "Your calendar connection needs to be renewed. Your other assistant capabilities remain available.",
        "Hay que renovar la conexión de tu calendario. El resto de capacidades del asistente sigue disponible.",
      ),
      strategy: b("Expired authorization handling", "Gestión de autorización caducada"),
    },
    {
      id: "r2",
      retries: 1,
      actionId: null,
      status: "resolved",
      at: at(-30),
      simulated: true,
      title: b("A briefing step was retried", "Se reintentó un paso del informe"),
      explanation: b(
        "One step did not answer in time. It was retried after a short wait and then completed.",
        "Un paso no respondió a tiempo. Se reintentó tras una breve espera y se completó.",
      ),
      strategy: b(
        "Transient-error retry with exponential backoff",
        "Reintento ante error transitorio con espera exponencial",
      ),
    },
    {
      id: "r3",
      retries: 0,
      actionId: null,
      status: "resolved",
      at: at(-52),
      simulated: true,
      title: b("A duplicate reminder was prevented", "Se evitó un recordatorio duplicado"),
      explanation: b(
        "The same reminder was requested twice. Only one was kept.",
        "Se pidió dos veces el mismo recordatorio. Solo se conservó uno.",
      ),
      strategy: b("Duplicate prevention", "Prevención de duplicados"),
    },
    {
      id: "r4",
      retries: 0,
      actionId: null,
      status: "monitoring",
      at: at(-75),
      simulated: true,
      title: b("A routine was safely suspended", "Una rutina se suspendió de forma segura"),
      explanation: b(
        "The follow-up routine stopped at its last checkpoint because it needs an approval. It will resume from there.",
        "La rutina de seguimiento se detuvo en su último punto de control porque necesita una aprobación. Se reanudará desde ahí.",
      ),
      strategy: b("Checkpoint-based task resumption", "Reanudación desde punto de control"),
    },
  ];

  const activity: ActivityRecord[] = [
    {
      id: "ac1",
      kind: "learning",
      actor: "assistant",
      scope: P,
      at: at(-20),
      text: b(
        "Trinity noticed that you prefer concise updates.",
        "Trinity observó que prefieres actualizaciones concisas.",
      ),
    },
    {
      id: "ac2",
      kind: "learning",
      actor: "assistant",
      scope: P,
      at: at(-48),
      text: b(
        "Trinity learned your preferred meeting hours.",
        "Trinity aprendió tus horas preferidas para reuniones.",
      ),
    },
    {
      id: "ac3",
      kind: "learning",
      actor: "assistant",
      scope: P,
      at: at(-3),
      text: b(
        "Trinity suggests establishing a weekly planning routine.",
        "Trinity sugiere establecer una rutina de planificación semanal.",
      ),
    },
    {
      id: "ac4",
      kind: "action",
      actor: "assistant",
      scope: P,
      at: at(-9),
      text: b(
        "Sample run: morning briefing prepared three priorities.",
        "Ejecución de ejemplo: el informe matutino preparó tres prioridades.",
      ),
    },
    {
      id: "ac5",
      kind: "approval",
      actor: "customer",
      scope: P,
      at: at(-10),
      text: b(
        "You rejected a suggestion to schedule calls before 9 AM.",
        "Rechazaste una sugerencia de programar llamadas antes de las 9.",
      ),
    },
    {
      id: "ac6",
      kind: "action",
      actor: "assistant",
      scope: B,
      at: at(-28),
      text: b(
        "Sample run: packaging checklist added to business tasks.",
        "Ejecución de ejemplo: lista de embalaje añadida a las tareas del negocio.",
      ),
    },
  ];

  return {
    version: 2,
    onboarded: false,
    signedIn: false,
    customer: { id: "cus_demo", name: "", email: "", createdAt: now, demo: true },
    assistant: {
      name: "Trinity",
      personality: "executive",
      tuning: { length: 40, formality: 60, humor: 20, initiative: 50, challenge: 40 },
      voice: { enabled: true, handsFree: false, speed: 50 },
      calibration: {
        status: "pending",
        responsibilities: [],
        informationStyle: "balanced",
        briefingTime: "07:00",
        workingHours: { start: "09:00", end: "17:00" },
        neverWithoutAsking: [],
      },
    },
    preferences: {
      language: "en",
      appearance: "dark",
      motion: "system",
      objectives: [],
      settingsLevel: "simple",
      autonomy: "copilot",
      notifications: {
        frequency: "balanced",
        quietHours: { enabled: true, start: "22:00", end: "07:00" },
        channels: { insights: true, approvals: true, routines: true, health: true },
      },
    },
    license: {
      id: "LIC-DEMO-0001",
      tier: "pro",
      key: "TRINITY-DEMO-PRO",
      status: "demo",
      activatedAt: now,
    },
    purchases: [],
    orders: [],
    ownedPacks: [],
    actions: [],
    commandRecent: [],
    commandFavorites: [],
    dismissedSuggestions: [],
    recovery: { fallbackAllowed: false, retryFailed: true, maxRetries: 3, notifyFailures: true },
    events: [],
    context: { mode: "personal", businessId: null },
    businesses: [
      {
        id: B,
        name: "Northlight Studio",
        industry: "Design & homeware",
        description: "Fictional sample business for the demonstration.",
      },
    ],
    hiddenCategories: [],
    providers: PROVIDERS.map((p) => ({ ...p })),
    providerConfig: {
      primary: null,
      model: null,
      fallback: null,
      taskPreferences: {},
      usageLimit: 500,
      spendingLimit: 20,
    },
    integrations: INTEGRATIONS.map((i) => ({ ...i })),
    memories,
    memorySuggestions,
    learning: { paused: false, disabledCategories: [] },
    conversations: [],
    activeConversationId: null,
    items,
    insights,
    automations,
    executions,
    approvals,
    notifications,
    devices,
    recoveryEvents,
    activity,
    feedback: [],
    boundaries: { dailyActions: 10, monthlyBudget: 0, hours: "working" },
    paused: false,
    pulse: "idle",
  };
}
