import type { SQL } from "bun";
import { scoped } from "./gateway";
import { modelPreferences, parsePreferences } from "./model-preferences";
import type { OperationIdentity } from "./operations";

/** Owner-set ceiling on model use. Amounts are tokens; the usage journal stores milliunits, which
 * equal tokens x 1000 for self-hosted and customer-owned models. Unsettled calls count in full. */
const UNIT = 1000;
const MAX = 1_000_000_000;
const MICROS_PER_CENT = 10_000;

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

async function usage(tx: SQL) {
  const [u] = await tx`SELECT
    COALESCE(sum(tokens) FILTER (WHERE today),0)::float8 AS day, COALESCE(sum(tokens),0)::float8 AS month,
    COALESCE(sum(cost_micros) FILTER (WHERE today),0)::float8 AS day_cost,
    COALESCE(sum(cost_micros),0)::float8 AS month_cost
    FROM (SELECT CASE WHEN status='settled' THEN actual ELSE maximum END AS tokens, cost_micros,
      created_at>=date_trunc('day',now()) AS today FROM inference_runs
      WHERE status<>'released' AND created_at>=date_trunc('month',now())) r`;
  return {
    day: Math.ceil(u.day / UNIT),
    month: Math.ceil(u.month / UNIT),
    dayCents: Math.ceil(u.day_cost / MICROS_PER_CENT),
    monthCents: Math.ceil(u.month_cost / MICROS_PER_CENT),
    dayCost: u.day_cost as number,
    monthCost: u.month_cost as number,
  };
}

/** How much of each set limit is used, for warnings before a run is refused. */
export async function budgetLevels(tx: SQL) {
  const max = await limits(tx);
  const used = await usage(tx);
  const share = (spent: number, limit: number | null) =>
    limit === null ? 0 : limit === 0 ? 1 : spent / limit;
  return [
    {
      window: "day" as const,
      share: Math.max(share(used.day, max.daily), share(used.dayCents, max.dailyCents)),
    },
    {
      window: "month" as const,
      share: Math.max(share(used.month, max.monthly), share(used.monthCents, max.monthlyCents)),
    },
  ];
}

async function limits(tx: SQL) {
  const [b] =
    await tx`SELECT daily_tokens,monthly_tokens,daily_cents,monthly_cents FROM workspace_budgets`;
  return {
    daily: (b?.daily_tokens ?? null) as number | null,
    monthly: (b?.monthly_tokens ?? null) as number | null,
    dailyCents: (b?.daily_cents ?? null) as number | null,
    monthlyCents: (b?.monthly_cents ?? null) as number | null,
  };
}

/** USD per million tokens, which is also micro-USD per token. Set by the operator. */
export function priceFor(
  model: string,
  raw: string | undefined,
): { input: number; output: number } | null {
  try {
    const catalog = JSON.parse(raw ?? "{}");
    if (
      !catalog ||
      typeof catalog !== "object" ||
      Array.isArray(catalog) ||
      !Object.hasOwn(catalog, model)
    )
      return null;
    const p = catalog[model];
    const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
    return p && ok(p.input) && ok(p.output) ? { input: p.input, output: p.output } : null;
  } catch {
    return null;
  }
}

export function price(model: string) {
  return priceFor(model, Bun.env["TRINITY_MODEL_PRICES_JSON"]);
}

/** The most a reservation could cost: every token at the dearer of the two prices. */
export function costBound(model: string, milliunits: number) {
  const p = price(model);
  return p ? Math.ceil((milliunits / UNIT) * Math.max(p.input, p.output)) : null;
}

/** Call inside the tenant scope with the workspace row locked, so admissions cannot race.
 * With a money limit, a model without a configured price is refused rather than assumed free. */
export async function withinBudget(tx: SQL, milliunits: number, model: string) {
  const limit = await limits(tx);
  if (Object.values(limit).every((v) => v === null)) return true;
  const used = await usage(tx);
  const next = Math.ceil(milliunits / UNIT);
  const cost = costBound(model, milliunits);
  if ((limit.dailyCents !== null || limit.monthlyCents !== null) && cost === null) return false;
  const under = (spent: number, add: number, max: number | null) =>
    max === null || spent + add <= max;
  return (
    under(used.day, next, limit.daily) &&
    under(used.month, next, limit.monthly) &&
    under(used.dayCost, cost ?? 0, scale(limit.dailyCents)) &&
    under(used.monthCost, cost ?? 0, scale(limit.monthlyCents))
  );
}

const scale = (cents: number | null) => (cents === null ? null : cents * MICROS_PER_CENT);

const amount = (v: unknown) =>
  v === null ||
  v === undefined ||
  (Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= MAX);

export async function budget(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
): Promise<Response | null> {
  if (path !== "/v1/budget") return null;
  const report = async (tx: SQL, code: string) => {
    const { dayCost: _d, monthCost: _m, ...used } = await usage(tx);
    return json(code, 200, {
      limits: await limits(tx),
      used,
      preferences: await modelPreferences(tx),
    });
  };
  if (req.method === "GET") return scoped(db, who, (tx) => report(tx, "ok"));
  if (req.method !== "POST") return json("method_not_allowed", 405);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const fields = ["daily", "monthly", "dailyCents", "monthlyCents"].map((k) => body?.[k]);
  if (!body || !("daily" in body) || !("monthly" in body) || !fields.every(amount))
    return json("invalid_budget", 400);
  const [daily, monthly] = fields.map((v) => (v ?? null) as number | null);
  const expected = body["expectedLimits"];
  const keys = ["daily", "monthly", "dailyCents", "monthlyCents"] as const;
  if (
    expected !== undefined &&
    (!expected ||
      typeof expected !== "object" ||
      Array.isArray(expected) ||
      keys.some((key) => !(key in expected) || !amount((expected as Record<string, unknown>)[key])))
  )
    return json("invalid_budget", 400);
  const preferences = parsePreferences(body);
  if (!preferences) return json("invalid_budget", 400);
  return scoped(db, who, async (tx) => {
    await tx`SELECT id FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
    // Older clients send only token ceilings. Omission must never silently remove a money ceiling.
    const current = await limits(tx);
    if (expected && keys.some((key) => (expected as Record<string, unknown>)[key] !== current[key]))
      return json("budget_changed", 409);
    const dailyCents =
      body["dailyCents"] === undefined ? current.dailyCents : (body["dailyCents"] as number | null);
    const monthlyCents =
      body["monthlyCents"] === undefined
        ? current.monthlyCents
        : (body["monthlyCents"] as number | null);
    await tx`INSERT INTO workspace_budgets(workspace_id,customer_id,daily_tokens,monthly_tokens,daily_cents,monthly_cents)
      VALUES(${who.workspace_id},${who.customer_id},${daily!},${monthly!},${dailyCents!},${monthlyCents!})
      ON CONFLICT(workspace_id) DO UPDATE SET daily_tokens=excluded.daily_tokens,
        monthly_tokens=excluded.monthly_tokens,daily_cents=excluded.daily_cents,
        monthly_cents=excluded.monthly_cents,updated_at=now()`;
    const next = { ...(await modelPreferences(tx)), ...preferences };
    await tx`UPDATE workspace_budgets SET preferred_model=${next.preferred},
      blocked_models=${JSON.stringify(next.blocked)}::text::jsonb,max_agents=${next.maxAgents}`;
    await tx`INSERT INTO audit_events(customer_id,workspace_id,kind)
      VALUES(${who.customer_id},${who.workspace_id},'budget_changed')`;
    return report(tx, "saved");
  });
}
