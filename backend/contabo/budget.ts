import type { SQL } from "bun";
import { scoped } from "./gateway";
import type { OperationIdentity } from "./operations";

/** Owner-set ceiling on model use. Amounts are tokens; the usage journal stores milliunits, which
 * equal tokens x 1000 for self-hosted and customer-owned models. Unsettled calls count in full. */
const UNIT = 1000;
const MAX = 1_000_000_000;

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

async function usage(tx: SQL) {
  const [u] = await tx`SELECT
    COALESCE(sum(CASE WHEN status='settled' THEN actual ELSE maximum END)
      FILTER (WHERE created_at>=date_trunc('day',now())),0)::float8 AS day,
    COALESCE(sum(CASE WHEN status='settled' THEN actual ELSE maximum END),0)::float8 AS month
    FROM inference_runs WHERE status<>'released' AND created_at>=date_trunc('month',now())`;
  return { day: Math.ceil(u.day / UNIT), month: Math.ceil(u.month / UNIT) };
}

async function limits(tx: SQL) {
  const [b] = await tx`SELECT daily_tokens,monthly_tokens FROM workspace_budgets`;
  return {
    daily: (b?.daily_tokens ?? null) as number | null,
    monthly: (b?.monthly_tokens ?? null) as number | null,
  };
}

/** Call inside the tenant scope with the workspace row locked, so admissions cannot race. */
export async function withinBudget(tx: SQL, milliunits: number) {
  const budget = await limits(tx);
  if (budget.daily === null && budget.monthly === null) return true;
  const used = await usage(tx);
  const next = Math.ceil(milliunits / UNIT);
  return (
    (budget.daily === null || used.day + next <= budget.daily) &&
    (budget.monthly === null || used.month + next <= budget.monthly)
  );
}

const amount = (v: unknown) =>
  v === null || (Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= MAX);

export async function budget(
  db: SQL,
  req: Request,
  who: OperationIdentity,
  path: string,
): Promise<Response | null> {
  if (path !== "/v1/budget") return null;
  if (req.method === "GET")
    return scoped(db, who, async (tx) =>
      json("ok", 200, { limits: await limits(tx), used: await usage(tx) }),
    );
  if (req.method !== "POST") return json("method_not_allowed", 405);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const daily = body?.["daily"];
  const monthly = body?.["monthly"];
  if (!amount(daily) || !amount(monthly)) return json("invalid_budget", 400);
  return scoped(db, who, async (tx) => {
    await tx`SELECT id FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
    await tx`INSERT INTO workspace_budgets(workspace_id,customer_id,daily_tokens,monthly_tokens)
      VALUES(${who.workspace_id},${who.customer_id},${daily as number | null},${monthly as number | null})
      ON CONFLICT(workspace_id) DO UPDATE SET daily_tokens=excluded.daily_tokens,
        monthly_tokens=excluded.monthly_tokens,updated_at=now()`;
    await tx`INSERT INTO audit_events(customer_id,workspace_id,kind)
      VALUES(${who.customer_id},${who.workspace_id},'budget_changed')`;
    return json("saved", 200, { limits: await limits(tx), used: await usage(tx) });
  });
}
