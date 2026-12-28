import { transition, type ActionState, type TrinityAction } from "@/domain/actions";
import { requiresApproval } from "@/domain/approvals";
import { parseAutomation } from "@/domain/automation-parser";
import { commandById, type SmartCommand } from "@/domain/commands";
import { activeScope, contextForTier, inScope } from "@/domain/context";
import { PACKS } from "@/domain/enhancements";
import { hasFeature } from "@/domain/entitlements";
import { allowedInSimulation, sanitizeProps, type EventType } from "@/domain/events";
import {
  buildOrder,
  canDemoAdvance,
  ownsPack,
  productBySku,
  type Order,
  type OrderStatus,
} from "@/domain/pricing";
import type { Automation, L, License, Purchase, Tier, WorkspaceItem } from "@/domain/types";
import { localize } from "@/i18n";
import { getState, nowIso, setState, uid } from "@/store/store";
import type {
  AnalyticsService,
  CheckoutService,
  CommandDestination,
  CommandService,
  EnhancementService,
  ExecutionService,
  RecoveryService,
} from "../contracts";
import { b, done, fail, LOCKED_ERROR, log, ok, PAUSED_ERROR, patchList, wait } from "./util";

/** Records a simulation-only product event with allow-listed properties. */
export function track(type: EventType, props?: Record<string, unknown>): void {
  if (!allowedInSimulation(type)) return;
  setState((s) => ({
    events: [
      {
        id: uid("ev"),
        type,
        props: sanitizeProps(props),
        at: nowIso(),
        environment: "simulation" as const,
      },
      ...s.events,
    ].slice(0, 200),
  }));
}

export function addItem(input: {
  scope: string;
  category: string;
  title: string;
  detail?: string;
  date?: string;
}): WorkspaceItem {
  const s = getState();
  const item: WorkspaceItem = {
    id: uid("it"),
    scope: input.scope,
    category: input.category,
    title: input.title,
    status: "open",
    order: s.items.reduce((max, i) => Math.max(max, i.order), 0) + 1,
    ...(input.detail ? { detail: input.detail } : {}),
    ...(input.date ? { date: input.date } : {}),
    ...(input.category === "goals" || input.category === "projects" || input.category === "learning"
      ? { progress: 0 }
      : {}),
  };
  setState({ items: [...s.items, item] });
  return item;
}

const TIER_SKU: Record<Tier, string> = {
  essential: "TRI-ESSENTIAL",
  pro: "TRI-PRO",
  omni: "TRI-OMNI",
};

/** Demo only: switches the tier without payment. Account, memory and settings are untouched. */
export function setTier(tier: Tier, key: string, purchase?: Purchase): License {
  const s = getState();
  const license: License = { ...s.license, tier, key, status: "demo", activatedAt: nowIso() };
  const entry: Purchase = purchase ?? {
    id: uid("pu"),
    sku: TIER_SKU[tier],
    amount: productBySku(TIER_SKU[tier])?.price.amount ?? 0,
    at: nowIso(),
    demo: true,
  };
  // A business the new tier does not include is closed; no data is removed.
  const context = contextForTier(s.context, tier, s.businesses);
  setState({ license, purchases: [entry, ...s.purchases], context });
  log(
    "license",
    b(
      `Demonstration license changed to ${tier.toUpperCase()}. Account, memory and settings kept.`,
      `Licencia de demostración cambiada a ${tier.toUpperCase()}. Se conservan la cuenta, la memoria y los ajustes.`,
    ),
  );
  return license;
}

// ---------------------------------------------------------------- actions

function findAction(id: string): TrinityAction | undefined {
  return getState().actions.find((a) => a.id === id);
}

function move(
  id: string,
  to: ActionState,
  patch: Partial<Pick<TrinityAction, "evidence" | "error" | "recovery">> = {},
): TrinityAction | null {
  const current = findAction(id);
  if (!current) return null;
  const next = transition(current, to, nowIso(), patch);
  if (next) setState((s) => ({ actions: patchList(s.actions, id, () => next) }));
  return next;
}

function settle(state: "completed" | "error") {
  setState({ pulse: state });
  setTimeout(() => {
    if (getState().pulse === state) setState({ pulse: "idle" });
  }, 2400);
}

type Outcome = { evidence: L } | { error: L };

/** Deterministic local handlers. Each one only changes items stored in this browser. */
function perform(command: SmartCommand, action: TrinityAction): Outcome {
  const s = getState();
  const lang = s.preferences.language;
  const say = (en: string, es: string) => localize(b(en, es), lang);
  const scope = action.scope;
  switch (command.id) {
    case "organize_day": {
      const tasks = inScope(s.items, scope)
        .filter((i) => i.category === "tasks" && i.status === "open")
        .sort((a, c) => (a.date ?? "9").localeCompare(c.date ?? "9"));
      const base = s.items.reduce((max, i) => Math.max(max, i.order), 0);
      const order = new Map(tasks.map((t, i) => [t.id, base + i + 1]));
      setState({
        items: s.items.map((i) =>
          order.has(i.id) ? { ...i, order: order.get(i.id) ?? i.order } : i,
        ),
      });
      return {
        evidence: b(
          `${tasks.length} open tasks are now in order of due date.`,
          `${tasks.length} tareas abiertas están ahora ordenadas por fecha.`,
        ),
      };
    }
    case "summarize_priorities": {
      const top = inScope(s.items, scope)
        .filter((i) => i.category === "tasks" && i.status === "open")
        .sort((a, c) => (a.date ?? "9").localeCompare(c.date ?? "9"))
        .slice(0, 3);
      if (top.length === 0)
        return {
          error: b(
            "There are no open tasks in this workspace to summarize.",
            "No hay tareas abiertas en este espacio para resumir.",
          ),
        };
      addItem({
        scope,
        category: "notes",
        title: say("My priorities", "Mis prioridades"),
        detail: top.map((t) => localize(t.title, lang)).join(" · "),
      });
      return {
        evidence: b(
          `A note with your ${top.length} most urgent tasks was saved.`,
          `Se guardó una nota con tus ${top.length} tareas más urgentes.`,
        ),
      };
    }
    case "plan_business_week": {
      const business = s.businesses[0];
      if (!business)
        return {
          error: b(
            "There is no business workspace yet. Add your business first.",
            "Aún no hay un espacio de negocio. Añade primero tu negocio.",
          ),
        };
      for (const [en, es] of [
        ["Review last week's numbers", "Revisar las cifras de la semana pasada"],
        ["Choose this week's top three priorities", "Elegir las tres prioridades de la semana"],
        ["Reply to open customer messages", "Responder a los mensajes de clientes pendientes"],
      ] as const) {
        addItem({ scope: business.id, category: "tasks", title: say(en, es) });
      }
      return {
        evidence: b(
          `Three planning tasks were added to ${business.name}.`,
          `Se añadieron tres tareas de planificación a ${business.name}.`,
        ),
      };
    }
    case "new_goal":
      addItem({
        scope: "personal",
        category: "goals",
        title: say("New goal (rename me)", "Nuevo objetivo (cámbiame el nombre)"),
      });
      return {
        evidence: b(
          "A new goal was added to your personal workspace.",
          "Se añadió un nuevo objetivo a tu espacio personal.",
        ),
      };
    case "create_reminder": {
      const when = new Date(Date.now() + 24 * 3600000);
      when.setHours(9, 0, 0, 0);
      addItem({
        scope,
        category: "tasks",
        title: say("Reminder (rename me)", "Recordatorio (cámbiame el nombre)"),
        date: when.toISOString(),
      });
      return {
        evidence: b(
          "A reminder for tomorrow at 9:00 was added to your tasks.",
          "Se añadió a tus tareas un recordatorio para mañana a las 9:00.",
        ),
      };
    }
    case "prepare_followup":
      addItem({
        scope,
        category: scope === "personal" ? "notes" : "communications",
        title: say("Follow-up draft", "Borrador de seguimiento"),
        detail: say("Draft only. Nothing was sent.", "Solo un borrador. No se envió nada."),
      });
      return {
        evidence: b(
          "A follow-up draft was saved. Nothing was sent to anyone.",
          "Se guardó un borrador de seguimiento. No se envió nada a nadie.",
        ),
      };
    case "add_task":
      addItem({
        scope,
        category: "tasks",
        title: say("New task (rename me)", "Nueva tarea (cámbiame el nombre)"),
      });
      return {
        evidence: b(
          "A new task was added to this workspace.",
          "Se añadió una nueva tarea a este espacio.",
        ),
      };
    case "pause_automations":
      setState((cur) => ({
        paused: true,
        executions: cur.executions.map((e) =>
          e.status === "active" ? { ...e, status: "paused" as const } : e,
        ),
      }));
      log(
        "safety",
        b(
          "Emergency pause turned on. All autonomous activity stopped.",
          "Pausa de emergencia activada. Toda la actividad autónoma se detuvo.",
        ),
      );
      return {
        evidence: b(
          "The emergency pause is on. Nothing will run until you resume.",
          "La pausa de emergencia está activa. Nada se ejecutará hasta que reanudes.",
        ),
      };
    default:
      return {
        error: b(
          "This command has no handler in the demonstration.",
          "Este comando no tiene acción en la demostración.",
        ),
      };
  }
}

async function execute(
  id: string,
): Promise<{ ok: true; value: undefined } | { ok: false; error: string }> {
  const action = findAction(id);
  const command = action?.commandId ? commandById(action.commandId) : undefined;
  if (!action || !command) return fail("missing");
  const immune = command.id === "pause_automations";
  for (const to of ["queued", "running"] as const) {
    if (!immune && getState().paused) {
      move(id, "paused");
      setState({ pulse: "offline" });
      return fail(PAUSED_ERROR);
    }
    if (!move(id, to)) return fail("invalid_state");
    setState({ pulse: to === "running" ? "executing" : "planning" });
    await wait(450);
  }
  const outcome = perform(command, action);
  if ("error" in outcome) {
    move(id, "failed", { error: outcome.error });
    setState((s) => ({
      recoveryEvents: [
        {
          id: uid("r"),
          retries: action.history.filter((h) => h.status === "recovery_pending").length,
          actionId: id,
          status: "needs_customer" as const,
          at: nowIso(),
          simulated: true as const,
          title: b(`“${action.title}” could not finish`, `«${action.title}» no pudo terminar`),
          explanation: outcome.error,
          strategy: b(
            "Stopped safely. You decide whether to try again.",
            "Detenido de forma segura. Tú decides si reintentar.",
          ),
        },
        ...s.recoveryEvents,
      ],
      ...(s.recovery.notifyFailures
        ? {
            notifications: [
              {
                id: uid("n"),
                kind: "health" as const,
                read: false,
                createdAt: nowIso(),
                to: "/actions" as const,
                title: b(`“${action.title}” failed`, `«${action.title}» falló`),
                body: outcome.error,
              },
              ...s.notifications,
            ],
          }
        : {}),
    }));
    settle("error");
    return fail("failed");
  }
  move(id, "verification_pending");
  await wait(350);
  // Completion is shown only together with its evidence, and always as a demonstration.
  move(id, "completed_verified", { evidence: outcome.evidence });
  const first = getState().actions.filter((a) => a.status === "completed_verified").length === 1;
  if (first) track("first_task_completed", { command: command.id });
  log(
    "action",
    b(
      `Demonstration: “${action.title}” completed inside the app.`,
      `Demostración: «${action.title}» completado dentro de la app.`,
    ),
    "assistant",
    action.scope,
  );
  settle("completed");
  return done;
}

const OPENS: Record<string, CommandDestination> = {
  create_automation: "builder",
  show_approvals: "approvals",
  show_learned: "brain",
  review_connections: "connections",
};
const AFTER: Record<string, CommandDestination> = {
  organize_day: "today",
  summarize_priorities: "workspace",
  new_goal: "workspace",
  plan_business_week: "workspace",
  create_reminder: "workspace",
  add_task: "workspace",
  prepare_followup: "workspace",
};

export const commands: CommandService = {
  async run(id, { approved }) {
    const command = commandById(id);
    if (!command) return fail("missing");
    const s = getState();
    if (command.feature && !hasFeature(s.license.tier, command.feature)) return fail(LOCKED_ERROR);
    setState({ commandRecent: [id, ...s.commandRecent.filter((x) => x !== id)].slice(0, 6) });
    if (command.mode === "open") return ok({ action: null, open: OPENS[id] ?? "today" });
    if (s.paused && id !== "pause_automations") return fail(PAUSED_ERROR);

    const now = nowIso();
    const needsApproval = requiresApproval(
      command.kind,
      s.preferences.autonomy,
      s.assistant.calibration.neverWithoutAsking,
    );
    const action: TrinityAction = {
      id: uid("act"),
      commandId: id,
      scope: id === "new_goal" ? "personal" : activeScope(s.context),
      capability: command.capability,
      title: command.label,
      intent: command.preview,
      input: "",
      permissions: command.permissions,
      approvalRequired: needsApproval,
      status: "draft",
      evidence: null,
      error: null,
      recovery: null,
      history: [{ status: "draft", at: now }],
      createdAt: now,
      updatedAt: now,
      simulated: true,
    };
    setState((cur) => ({ actions: [action, ...cur.actions].slice(0, 60), pulse: "planning" }));
    move(action.id, "proposed");
    if (needsApproval) {
      move(action.id, "awaiting_approval");
      if (!approved) {
        setState({ pulse: "awaiting_approval" });
        return ok({ action: findAction(action.id) ?? action });
      }
    }
    move(action.id, "approved");
    const result = await execute(action.id);
    const latest = findAction(action.id) ?? action;
    if (!result.ok && result.error === PAUSED_ERROR) return fail(PAUSED_ERROR);
    const open = result.ok ? AFTER[id] : undefined;
    return ok({ action: latest, ...(open ? { open } : {}) });
  },
  toggleFavorite(id) {
    setState((s) => ({
      commandFavorites: s.commandFavorites.includes(id)
        ? s.commandFavorites.filter((x) => x !== id)
        : [...s.commandFavorites, id],
    }));
  },
};

export const execution: ExecutionService = {
  async approve(actionId) {
    if (getState().paused) return fail(PAUSED_ERROR);
    if (!move(actionId, "approved")) return fail("invalid_state");
    log(
      "approval",
      b(
        "You approved an action. Demonstration: nothing was carried out outside the app.",
        "Aprobaste una acción. Demostración: no se realizó nada fuera de la app.",
      ),
    );
    return execute(actionId);
  },
  cancel(actionId) {
    if (!move(actionId, "cancelled")) return fail("invalid_state");
    if (getState().pulse === "awaiting_approval") setState({ pulse: "idle" });
    return done;
  },
  async retry(actionId) {
    const s = getState();
    const action = findAction(actionId);
    if (!action) return fail("missing");
    if (s.paused) return fail(PAUSED_ERROR);
    if (action.status === "failed") {
      const retries = action.history.filter((h) => h.status === "recovery_pending").length;
      if (!s.recovery.retryFailed || retries >= s.recovery.maxRetries) return fail("retry_limit");
      move(actionId, "recovery_pending", {
        error: null,
        recovery: b(
          `Retry ${retries + 1} of ${s.recovery.maxRetries}, started by you.`,
          `Reintento ${retries + 1} de ${s.recovery.maxRetries}, iniciado por ti.`,
        ),
      });
      setState({ pulse: "recovering" });
      await wait(500);
    } else if (action.status !== "paused") return fail("invalid_state");
    return execute(actionId);
  },
};

// ---------------------------------------------------------------- commerce

function setOrder(id: string, status: OrderStatus): Order | null {
  const order = getState().orders.find((o) => o.id === id);
  if (!order || !canDemoAdvance(order.status, status)) return null;
  const next: Order = { ...order, status, updatedAt: nowIso() };
  setState((s) => ({ orders: patchList(s.orders, id, () => next) }));
  return next;
}

export const checkout: CheckoutService = {
  place({ targetTier, packs, email }) {
    const s = getState();
    const draft = buildOrder({
      currentTier: s.license.tier,
      targetTier,
      packs,
      ownedPacks: s.ownedPacks,
    });
    if (!draft.ok) return fail(draft.error);
    const now = nowIso();
    const order: Order = {
      id: `ORD-DEMO-${Date.now().toString(36).toUpperCase()}`,
      items: draft.value.items,
      total: draft.value.total,
      email: email.trim(),
      status: "payment_pending",
      createdAt: now,
      updatedAt: now,
      demo: true,
    };
    setState({ orders: [order, ...s.orders].slice(0, 20) });
    track("checkout_initiated", { sku: order.items[0]?.sku ?? "" });
    return ok(order);
  },
  async checkPayment(orderId) {
    await wait(900);
    // No payment provider is connected, so nothing can be verified. The order is never marked as paid.
    const next = setOrder(orderId, "verification_unavailable");
    return next ? ok(next) : fail("invalid_state");
  },
  async activateDemo(orderId) {
    const pending = setOrder(orderId, "license_pending");
    if (!pending) return fail("invalid_state");
    await wait(900);
    for (const item of pending.items) {
      const product = productBySku(item.sku);
      const purchase: Purchase = {
        id: uid("pu"),
        sku: item.sku,
        amount: item.price.amount,
        at: nowIso(),
        demo: true,
      };
      if (product?.tier)
        setTier(product.tier, `TRINITY-DEMO-${product.tier.toUpperCase()}`, purchase);
      else if (product?.pack && !ownsPack(getState().ownedPacks, product.pack)) {
        const pack = product.pack;
        setState((cur) => ({
          ownedPacks: [...cur.ownedPacks, pack],
          purchases: [purchase, ...cur.purchases],
        }));
        log(
          "license",
          b(
            "QuickStart Automation Pack added (demonstration).",
            "Pack de automatización QuickStart añadido (demostración).",
          ),
        );
      }
    }
    const active = setOrder(orderId, "license_active");
    track("license_activated", { tier: getState().license.tier });
    return active ? ok(active) : fail("invalid_state");
  },
  cancel(orderId) {
    setOrder(orderId, "cancelled");
  },
};

export const enhancements: EnhancementService = {
  installTemplate(templateId) {
    const s = getState();
    const pack = Object.values(PACKS).find((p) => p.templates.some((t) => t.id === templateId));
    const template = pack?.templates.find((t) => t.id === templateId);
    if (!pack || !template) return fail("missing");
    if (!ownsPack(s.ownedPacks, pack.id)) return fail("not_owned");
    if (!hasFeature(s.license.tier, pack.requires)) return fail(LOCKED_ERROR);
    const lang = s.preferences.language;
    const draft = parseAutomation(localize(template.prompt, lang), lang);
    // Installed switched off: no connection is enabled and nothing runs until the customer decides.
    const automation: Automation = {
      ...draft,
      id: uid("a"),
      scope: activeScope(s.context),
      enabled: false,
    };
    setState({ automations: [automation, ...s.automations] });
    track("routine_created", { pack: pack.id });
    log(
      "action",
      b(
        `Template “${draft.name}” installed as a routine (switched off).`,
        `Plantilla «${draft.name}» instalada como rutina (desactivada).`,
      ),
      "customer",
      automation.scope,
    );
    return ok(automation);
  },
  setOwned(pack, owned) {
    setState((s) => ({
      ownedPacks: owned
        ? [...new Set([...s.ownedPacks, pack])]
        : s.ownedPacks.filter((p) => p !== pack),
    }));
  },
};

export const recovery: RecoveryService = {
  configure(patch) {
    setState((s) => ({ recovery: { ...s.recovery, ...patch } }));
  },
};

export const analytics: AnalyticsService = {
  track,
  clear() {
    setState({ events: [] });
  },
};
