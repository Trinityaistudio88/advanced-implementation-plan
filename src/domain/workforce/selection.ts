import type { Tier } from "../types";
import { SPECIALISTS, type Category, type Specialist } from "./agents";
import { workforceLimits } from "./limits";

export type Intent =
  | "conversation"
  | "factual_question"
  | "research"
  | "deep_research"
  | "document_creation"
  | "document_analysis"
  | "creative"
  | "technical"
  | "business_strategy"
  | "financial_analysis"
  | "productivity"
  | "data_analysis"
  | "project_management"
  | "planning"
  | "learning"
  | "comparison"
  | "decision_support"
  | "external_action"
  | "recurring_workflow"
  | "high_risk"
  | "ambiguous";

export type Mode = "direct" | "specialist" | "workforce" | "clarify";

export interface Classification {
  intent: Intent;
  confidence: number;
  complexity: "low" | "medium" | "high";
  mode: Mode;
  capabilities: string[];
  risk: "low" | "medium" | "high";
  verification: "deterministic" | "independent";
  requiresApproval: boolean;
  /** Always empty in this release: specialists have no tools (Prompt 08). */
  requiredTools: string[];
  notices: string[];
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function signalHits(text: string, signals: readonly string[]): number {
  const lower = text.toLowerCase();
  return signals.filter((signal) => new RegExp(`(^|[^\\p{L}])${escape(signal)}`, "u").test(lower))
    .length;
}

const EXTERNAL =
  /\b(send|email (it|him|her|them)|pay|buy|purchase|transfer|delete|publish|post (it|this)|book (it|the))\b/i;
const RECURRING = /\b(every (day|week|month)|daily|weekly|monthly|cada (día|semana|mes))\b/i;
const HIGH_RISK = /\b(diagnos|medication|dosage|lawsuit|legal advice|invest my|loan)/i;
const WORK =
  /\b(create|build|write|analy[sz]e|research|plan|prepare|design|develop|draft|review|make|crea|escribe|analiza|investiga|prepara|diseña)/i;

/** Deterministic, explainable and free: no model call is spent deciding what to do. */
export function classify(objective: string, hasDocument = false): Classification {
  const text = objective.trim();
  const matched = SPECIALISTS.filter((a) => a.category !== "governance")
    .map((a) => ({ a, hits: signalHits(text, a.signals) }))
    .filter((m) => m.hits > 0)
    .sort((x, y) => y.hits - x.hits);
  const words = text.split(/\s+/).filter(Boolean).length;
  const asksForWork = WORK.test(text) || hasDocument;
  const notices: string[] = [];
  const external = EXTERNAL.test(text);
  if (external)
    notices.push("External actions are not available yet. Specialists prepare drafts only.");
  if (RECURRING.test(text))
    notices.push("Recurring execution is not available for missions yet. This runs once.");
  const risk = external || HIGH_RISK.test(text) ? "high" : matched.length > 2 ? "medium" : "low";
  if (HIGH_RISK.test(text))
    notices.push(
      "Information only. Confirm health, legal or investment choices with a professional.",
    );

  let mode: Mode;
  if (asksForWork && matched.length === 0 && words < 6 && !hasDocument) mode = "clarify";
  else if (!asksForWork && matched.length < 2) mode = "direct";
  else mode = matched.length > 1 ? "workforce" : "specialist";

  return {
    intent: intentOf(text, matched[0]?.a, mode, hasDocument, external),
    confidence: matched.length ? Math.min(0.9, 0.5 + 0.1 * matched[0]!.hits) : 0.3,
    complexity: matched.length > 3 ? "high" : matched.length > 1 ? "medium" : "low",
    mode,
    capabilities: matched.map((m) => m.a.id),
    risk,
    verification: mode === "workforce" || risk === "high" ? "independent" : "deterministic",
    requiresApproval: mode === "workforce" || risk === "high",
    requiredTools: [],
    notices,
  };
}

function intentOf(
  text: string,
  top: Specialist | undefined,
  mode: Mode,
  hasDocument: boolean,
  external: boolean,
): Intent {
  if (external) return "external_action";
  if (mode === "clarify") return "ambiguous";
  if (RECURRING.test(text)) return "recurring_workflow";
  if (HIGH_RISK.test(text)) return "high_risk";
  if (mode === "direct") return text.endsWith("?") ? "factual_question" : "conversation";
  if (hasDocument) return "document_analysis";
  if (/\bcompare|\bversus\b|\bvs\b/i.test(text)) return "comparison";
  const byId: Partial<Record<string, Intent>> = {
    "deep-research": "deep_research",
    "financial-analyst": "financial_analysis",
    "budget-planner": "financial_analysis",
    "data-analyst": "data_analysis",
    "project-manager": "project_management",
    "decision-analyst": "decision_support",
    learning: "learning",
    "writing-assistant": "document_creation",
  };
  const byCategory: Record<Category, Intent> = {
    executive: "planning",
    research: "research",
    business: "business_strategy",
    creative: "creative",
    technical: "technical",
    data: "data_analysis",
    personal: "productivity",
    governance: "document_analysis",
  };
  return top ? (byId[top.id] ?? byCategory[top.category]) : "document_creation";
}

export interface SelectionContext {
  tier: Tier;
  capabilities: readonly string[];
  /** Verified pass rate per specialist from this workspace's own history, 0..1. */
  history?: Readonly<Record<string, number>>;
  preferred?: readonly string[];
}

/** Initial weights (configuration, not business law). Cost and latency are not differentiators
 * while every specialist shares one model route, so they are omitted rather than invented. */
export const RANK_WEIGHTS = { capability: 0.35, history: 0.2, context: 0.15, preference: 0.1 };

export function selectSpecialists(context: SelectionContext): Specialist[] {
  const max = workforceLimits(context.tier).specialists;
  const eligible = SPECIALISTS.filter(
    (a) => a.category !== "governance" && context.capabilities.includes(a.id),
  );
  const dominant = eligible.find((a) => a.id === context.capabilities[0])?.category;
  const score = (a: Specialist) =>
    RANK_WEIGHTS.capability *
      (1 - context.capabilities.indexOf(a.id) / context.capabilities.length) +
    RANK_WEIGHTS.history * (context.history?.[a.id] ?? 0.5) +
    RANK_WEIGHTS.context * (a.category === dominant ? 1 : 0) +
    RANK_WEIGHTS.preference * (context.preferred?.includes(a.id) ? 1 : 0);
  const ranked = [...eligible].sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
  return ranked.slice(0, max);
}

/** The reviewer is never one of the producers. */
export function selectReviewer(objective: string): Specialist {
  const governance = SPECIALISTS.filter((a) => a.category === "governance");
  const best = governance
    .map((a) => ({ a, hits: signalHits(objective, a.signals) }))
    .filter((m) => m.hits > 0)
    .sort((x, y) => y.hits - x.hits)[0];
  return best?.a ?? governance[0]!;
}
