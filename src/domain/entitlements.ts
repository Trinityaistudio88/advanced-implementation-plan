import type { Entitlement, MemoryCategory, Tier } from "./types";

/**
 * The single source of truth for what each tier unlocks.
 * The interface only reflects this table: the future backend must enforce
 * the same rules independently, because hiding a control is not security.
 */
export const TIER_ORDER: readonly Tier[] = ["essential", "pro", "omni"];

/** Provisional one-time license prices in US dollars. */
export const TIER_PRICE: Record<Tier, number> = { essential: 19, pro: 49, omni: 99 };

export const FEATURES = {
  "assistant.core": "essential",
  "assistant.voice": "essential",
  "provider.connect": "essential",
  "memory.basic": "essential",
  "workspace.personal": "essential",
  "integrations.basic": "essential",
  "routines.limited": "essential",
  "learning.advanced": "pro",
  "insights.proactive": "pro",
  "memory.advanced": "pro",
  "automation.builder": "pro",
  "workspace.business": "pro",
  "integrations.expanded": "pro",
  "routines.advanced": "pro",
  "workforce.collaboration": "pro",
  "actions.read": "essential",
  "plays.everyday": "essential",
  "plays.business": "pro",
  "actions.write": "pro",
  "specialists.advanced": "omni",
  "workspace.multiBusiness": "omni",
  "ai.routing": "omni",
  "orchestration.advanced": "omni",
  "autonomy.expanded": "omni",
  "business.intelligence": "omni",
} as const satisfies Record<string, Tier>;

export type Feature = keyof typeof FEATURES;

const LABELS: Record<Feature, { en: string; es: string }> = {
  "assistant.core": { en: "Core AI assistant", es: "Asistente de IA principal" },
  "assistant.voice": { en: "Text and supported voice interaction", es: "Texto y voz compatible" },
  "provider.connect": {
    en: "Authorized AI provider connection",
    es: "Conexión autorizada con un proveedor de IA",
  },
  "memory.basic": { en: "Basic personal memory", es: "Memoria personal básica" },
  "workspace.personal": { en: "Personal organization", es: "Organización personal" },
  "integrations.basic": { en: "Basic integrations", es: "Integraciones básicas" },
  "routines.limited": { en: "Limited routines", es: "Rutinas limitadas" },
  "learning.advanced": { en: "Advanced personal learning", es: "Aprendizaje personal avanzado" },
  "insights.proactive": { en: "Proactive suggestions", es: "Sugerencias proactivas" },
  "memory.advanced": { en: "Advanced memory", es: "Memoria avanzada" },
  "automation.builder": { en: "Automation builder", es: "Creador de automatizaciones" },
  "workspace.business": {
    en: "Personal and business workspaces",
    es: "Espacios personal y de negocio",
  },
  "integrations.expanded": { en: "Expanded integrations", es: "Integraciones ampliadas" },
  "routines.advanced": { en: "Advanced routines", es: "Rutinas avanzadas" },
  "workforce.collaboration": {
    en: "Multi-specialist missions",
    es: "Misiones con varios especialistas",
  },
  "plays.everyday": { en: "One-tap everyday plays", es: "Jugadas diarias de un toque" },
  "plays.business": { en: "One-tap business plays", es: "Jugadas de negocio de un toque" },
  "actions.read": { en: "Web research actions", es: "Acciones de consulta web" },
  "actions.write": {
    en: "Approved actions that change things",
    es: "Acciones aprobadas que modifican cosas",
  },
  "specialists.advanced": {
    en: "Advisor council: up to three expert advisors at once",
    es: "Consejo de asesores: hasta tres expertos a la vez",
  },
  "workspace.multiBusiness": {
    en: "Multiple business workspaces",
    es: "Varios espacios de negocio",
  },
  "ai.routing": { en: "Advanced AI routing", es: "Enrutamiento avanzado de IA" },
  "orchestration.advanced": {
    en: "Advanced workflow orchestration",
    es: "Orquestación avanzada de flujos",
  },
  "autonomy.expanded": { en: "Expanded autonomy controls", es: "Controles de autonomía ampliados" },
  "business.intelligence": {
    en: "Advanced business intelligence",
    es: "Inteligencia de negocio avanzada",
  },
};

/** Listed in a plan but not built on the server yet. Customers are never told they have these. */
export const NOT_YET_DELIVERED: ReadonlySet<Feature> = new Set<Feature>([
  "workspace.multiBusiness",
  "business.intelligence",
  "autonomy.expanded",
]);

export const ENTITLEMENTS: Entitlement[] = (Object.keys(FEATURES) as Feature[]).map((feature) => ({
  feature,
  minTier: FEATURES[feature],
  label: LABELS[feature],
}));

export function tierRank(tier: Tier): number {
  return TIER_ORDER.indexOf(tier);
}

export function tierIncludes(current: Tier, required: Tier): boolean {
  return tierRank(current) >= tierRank(required);
}

export function hasFeature(tier: Tier, feature: Feature): boolean {
  return tierIncludes(tier, FEATURES[feature]);
}

export function requiredTier(feature: Feature): Tier {
  return FEATURES[feature];
}

export function featuresIntroducedBy(tier: Tier): Entitlement[] {
  // These lists are shown to buyers, so what is not built is never among them.
  return ENTITLEMENTS.filter(
    (e) => e.minTier === tier && !NOT_YET_DELIVERED.has(e.feature as Feature),
  );
}

/** Essential keeps a small number of routines; Pro and Omni are not capped by the license. */
export const ESSENTIAL_ROUTINE_LIMIT = 3;

export function canAddRoutine(tier: Tier, currentCount: number): boolean {
  return hasFeature(tier, "routines.advanced") || currentCount < ESSENTIAL_ROUTINE_LIMIT;
}

const BASIC_MEMORY: readonly MemoryCategory[] = ["identity", "preference", "goal"];

export function memoryCategoryTier(category: MemoryCategory): Tier {
  return BASIC_MEMORY.includes(category) ? "essential" : "pro";
}

export function canUseMemoryCategory(tier: Tier, category: MemoryCategory): boolean {
  return tierIncludes(tier, memoryCategoryTier(category));
}

export function maxBusinesses(tier: Tier): number {
  if (hasFeature(tier, "workspace.multiBusiness")) return Number.POSITIVE_INFINITY;
  return hasFeature(tier, "workspace.business") ? 1 : 0;
}
