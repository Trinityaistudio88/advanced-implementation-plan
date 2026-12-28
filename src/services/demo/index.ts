import { composeReply } from "@/assistant/compose";
import { canExecute, requiresApproval } from "@/domain/approvals";
import { parseAutomation } from "@/domain/automation-parser";
import { activeScope, contextForTier } from "@/domain/context";
import {
  canAddRoutine,
  hasFeature,
  maxBusinesses,
  canUseMemoryCategory,
  tierIncludes,
} from "@/domain/entitlements";
import { acceptSuggestion, canLearn, confirmMemory, editMemory } from "@/domain/memory";
import { deliverInsights } from "@/domain/insights";
import { hasFeature as tierHas } from "@/domain/entitlements";
import { reviewMemory } from "@/domain/memory";
import type { Automation, Conversation, MemoryRecord, Message, Tier } from "@/domain/types";
import { localize } from "@/i18n";
import { getState, nowIso, resetDemo, setState, uid } from "@/store/store";
import type { HealthRow, Services } from "../contracts";
import {
  addItem,
  analytics,
  checkout,
  commands,
  enhancements,
  execution,
  recovery,
  setTier,
  track,
} from "./extended";
import { b, done, fail, LOCKED_ERROR, log, ok, PAUSED_ERROR, patchList, wait } from "./util";

const DEMO_KEYS: Record<string, Tier> = {
  "TRINITY-DEMO-ESSENTIAL": "essential",
  "TRINITY-DEMO-PRO": "pro",
  "TRINITY-DEMO-OMNI": "omni",
};
export const DEMO_LICENSE_KEYS = Object.keys(DEMO_KEYS);

function activeConversation(): Conversation {
  const s = getState();
  const existing = s.conversations.find((c) => c.id === s.activeConversationId);
  if (existing) return existing;
  const fresh: Conversation = {
    id: uid("cv"),
    title: "",
    scope: activeScope(s.context),
    updatedAt: nowIso(),
    messages: [],
  };
  setState({ conversations: [fresh, ...s.conversations], activeConversationId: fresh.id });
  return fresh;
}

function pushMessage(conversationId: string, message: Message) {
  setState((s) => ({
    conversations: patchList(s.conversations, conversationId, (c) => ({
      ...c,
      title: c.title || (message.role === "user" ? message.text.slice(0, 48) : c.title),
      updatedAt: message.createdAt,
      messages: [...c.messages, message],
    })),
  }));
}

function patchMessage(messageId: string, patch: (m: Message) => Message) {
  setState((s) => ({
    conversations: s.conversations.map((c) =>
      c.messages.some((m) => m.id === messageId)
        ? { ...c, messages: patchList(c.messages, messageId, patch) }
        : c,
    ),
  }));
}

export const demoServices: Services = {
  auth: {
    async requestEmailLink(email) {
      await wait(700);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("invalid_email");
      return ok({ simulated: true });
    },
    async signIn({ name, email }) {
      await wait(400);
      setState((s) => ({
        signedIn: true,
        customer: { ...s.customer, name: name.trim(), email: email.trim() },
      }));
      return done;
    },
    async signOut() {
      setState({ signedIn: false, onboarded: false });
    },
    async deleteAccount() {
      resetDemo();
    },
    async removeDevice(id) {
      setState((s) => ({ devices: s.devices.filter((d) => d.id !== id || d.current) }));
      log("setting", b("A device was signed out.", "Se cerró la sesión de un dispositivo."));
    },
  },

  license: {
    async activate(key) {
      await wait(600);
      const tier = DEMO_KEYS[key.trim().toUpperCase()];
      if (!tier) return fail("unknown_key");
      return ok(setTier(tier, key.trim().toUpperCase()));
    },
    async recover(email) {
      await wait(600);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("invalid_email");
      track("account_recovery_initiated");
      return ok({ simulated: true });
    },
    async changeTier(tier) {
      await wait(500);
      return setTier(tier, `TRINITY-DEMO-${tier.toUpperCase()}`);
    },
  },

  profile: {
    updateCustomer(patch) {
      setState((s) => ({ customer: { ...s.customer, ...patch } }));
    },
    updateAssistant(patch) {
      setState((s) => ({ assistant: { ...s.assistant, ...patch } }));
    },
    updatePreferences(patch) {
      setState((s) => ({ preferences: { ...s.preferences, ...patch } }));
    },
    completeOnboarding() {
      setState({ onboarded: true, signedIn: true });
      track("onboarding_completed", { language: getState().preferences.language });
      log("setting", b("Setup completed.", "Configuración completada."));
    },
    calibrate(patch) {
      setState((s) => {
        const calibration = { ...s.assistant.calibration, ...patch };
        // Each answer changes something visible: reply length follows the information style.
        const length = patch.informationStyle
          ? { brief: 20, balanced: 50, detailed: 80 }[patch.informationStyle]
          : s.assistant.tuning.length;
        return {
          assistant: { ...s.assistant, calibration, tuning: { ...s.assistant.tuning, length } },
        };
      });
      if (patch.status === "done") {
        track("assistant_personalized");
        log("setting", b("Quick-start answers saved.", "Respuestas de inicio rápido guardadas."));
      }
    },
    dismissSuggestion(id) {
      setState((s) => ({ dismissedSuggestions: [...new Set([...s.dismissedSuggestions, id])] }));
    },
  },

  assistant: {
    async send({ text, attachments, onDelta, signal }) {
      const conversation = activeConversation();
      const userMessage: Message = {
        id: uid("ms"),
        role: "user",
        text,
        simulated: false,
        createdAt: nowIso(),
        ...(attachments?.length ? { attachments } : {}),
      };
      pushMessage(conversation.id, userMessage);

      const reply = composeReply(text, getState());
      if (
        getState()
          .conversations.flatMap((c) => c.messages)
          .filter((m) => m.role === "user").length === 1
      )
        track("first_interaction_completed");
      for (const stage of reply.stages) {
        setState({ pulse: stage });
        await wait(650);
        if (signal?.aborted) {
          setState({ pulse: "idle" });
          return null;
        }
      }
      setState({ pulse: "speaking" });
      const words = reply.text.split(" ");
      let shown = "";
      for (const word of words) {
        if (signal?.aborted) break;
        shown = shown ? `${shown} ${word}` : word;
        onDelta(shown);
        await wait(28);
      }

      const cards = [...reply.cards];
      if (reply.approval) {
        const approval = demoServices.approvals.request(reply.approval);
        cards.unshift({ kind: "confirmation", approvalId: approval.id });
      }
      if (reply.memorySuggestion) {
        const s = getState();
        setState({
          memorySuggestions: [
            {
              id: uid("sg"),
              category: "preference",
              content: reply.memorySuggestion,
              reason: b(
                "You asked Trinity to remember this.",
                "Le pediste a Trinity que lo recordara.",
              ),
              scope: activeScope(s.context),
              createdAt: nowIso(),
            },
            ...s.memorySuggestions,
          ],
        });
      }
      const message: Message = {
        id: uid("ms"),
        role: "assistant",
        text: signal?.aborted ? shown : reply.text,
        simulated: true,
        createdAt: nowIso(),
        cards,
      };
      pushMessage(conversation.id, message);
      setState({ pulse: reply.endState });
      if (reply.switchTo) {
        // The earlier thread stays in its own workspace; the new workspace starts a clean one.
        const result = demoServices.workspace.setContext(reply.switchTo.context, {
          keepConversation: true,
        });
        if (result.ok) {
          const fresh: Conversation = {
            id: uid("cv"),
            title: reply.switchTo.title,
            scope: activeScope(reply.switchTo.context),
            updatedAt: nowIso(),
            messages: [
              {
                id: uid("ms"),
                role: "assistant",
                text: reply.switchTo.welcome,
                simulated: true,
                createdAt: nowIso(),
              },
            ],
          };
          setState((cur) => ({
            conversations: [fresh, ...cur.conversations],
            activeConversationId: fresh.id,
          }));
        }
      }
      if (reply.endState === "completed") {
        setTimeout(() => {
          if (getState().pulse === "completed") setState({ pulse: "idle" });
        }, 2600);
      }
      return message;
    },
    startConversation() {
      const s = getState();
      const fresh: Conversation = {
        id: uid("cv"),
        title: "",
        scope: activeScope(s.context),
        updatedAt: nowIso(),
        messages: [],
      };
      setState({
        conversations: [fresh, ...s.conversations.filter((c) => c.messages.length > 0)],
        activeConversationId: fresh.id,
        pulse: "idle",
      });
      return fresh.id;
    },
    openConversation(id) {
      setState({ activeConversationId: id });
    },
    deleteConversation(id) {
      setState((s) => ({
        conversations: s.conversations.filter((c) => c.id !== id),
        activeConversationId: s.activeConversationId === id ? null : s.activeConversationId,
      }));
    },
    rate(messageId, rating) {
      patchMessage(messageId, (m) => ({ ...m, rating }));
      setState((s) => ({
        feedback: [{ id: uid("fb"), messageId, rating, at: nowIso() }, ...s.feedback],
      }));
    },
    correct(messageId, correction) {
      patchMessage(messageId, (m) => ({ ...m, correction, rating: "down" }));
      setState((s) => ({
        feedback: [
          { id: uid("fb"), messageId, rating: "down", correction, at: nowIso() },
          ...s.feedback,
        ],
      }));
      log(
        "learning",
        b(`You corrected a reply: “${correction}”`, `Corregiste una respuesta: «${correction}»`),
      );
    },
    saveCardItems(messageId, cardIndex) {
      const s = getState();
      const message = s.conversations.flatMap((c) => c.messages).find((m) => m.id === messageId);
      const card = message?.cards?.[cardIndex];
      if (!card || card.kind !== "tasks" || card.saved) return;
      const scope = activeScope(s.context);
      for (const title of card.items) {
        addItem({ scope, category: card.category, title: localize(title, s.preferences.language) });
      }
      patchMessage(messageId, (m) => ({
        ...m,
        cards: (m.cards ?? []).map((c, i) =>
          i === cardIndex && c.kind === "tasks" ? { ...c, saved: true } : c,
        ),
      }));
    },
    setPulse(state) {
      setState({ pulse: state });
    },
  },

  memory: {
    add({ category, content, scope }) {
      const s = getState();
      if (!canUseMemoryCategory(s.license.tier, category)) return fail(LOCKED_ERROR);
      const record: MemoryRecord = {
        id: uid("m"),
        category,
        content,
        scope,
        status: "confirmed",
        provenance: "user_supplied",
        sensitive: false,
        consent: "explicit",
        retention: "until_deleted",
        reviewedAt: nowIso(),
        confidence: "high",
        source: b("Added by you", "Añadido por ti"),
        updatedAt: nowIso(),
        archived: false,
      };
      setState({ memories: [record, ...s.memories] });
      log("memory", b("You added a memory.", "Añadiste un recuerdo."), "customer", scope);
      return ok(record);
    },
    edit(id, content) {
      setState((s) => ({
        memories: patchList(s.memories, id, (m) => editMemory(m, content, nowIso())),
      }));
    },
    confirm(id) {
      setState((s) => ({ memories: patchList(s.memories, id, (m) => confirmMemory(m, nowIso())) }));
      track("memory_preference_confirmed");
      log(
        "memory",
        b(
          "You confirmed something Trinity had inferred.",
          "Confirmaste algo que Trinity había deducido.",
        ),
      );
    },
    reject(id) {
      setState((s) => ({ memories: s.memories.filter((m) => m.id !== id) }));
      log(
        "memory",
        b(
          "You rejected an inferred memory. It was removed.",
          "Rechazaste un recuerdo deducido. Se eliminó.",
        ),
      );
    },
    archive(id, archived) {
      setState((s) => ({ memories: patchList(s.memories, id, (m) => ({ ...m, archived })) }));
    },
    remove(id) {
      setState((s) => ({ memories: s.memories.filter((m) => m.id !== id) }));
      log("memory", b("You deleted a memory.", "Eliminaste un recuerdo."));
    },
    acceptSuggestion(id) {
      const s = getState();
      const suggestion = s.memorySuggestions.find((x) => x.id === id);
      if (!suggestion) return fail("missing");
      if (!canLearn(s.learning, suggestion.category)) return fail(PAUSED_ERROR);
      if (!canUseMemoryCategory(s.license.tier, suggestion.category)) return fail(LOCKED_ERROR);
      setState({
        memories: [acceptSuggestion(suggestion, uid("m"), nowIso()), ...s.memories],
        memorySuggestions: s.memorySuggestions.filter((x) => x.id !== id),
      });
      log(
        "learning",
        b("You approved a memory suggestion.", "Aprobaste una sugerencia de memoria."),
        "customer",
        suggestion.scope,
      );
      return done;
    },
    dismissSuggestion(id) {
      setState((s) => ({ memorySuggestions: s.memorySuggestions.filter((x) => x.id !== id) }));
      log(
        "learning",
        b("You declined a memory suggestion.", "Rechazaste una sugerencia de memoria."),
      );
    },
    setPaused(paused) {
      setState((s) => ({ learning: { ...s.learning, paused } }));
      log(
        "learning",
        paused
          ? b("Learning paused.", "Aprendizaje en pausa.")
          : b("Learning resumed.", "Aprendizaje reanudado."),
      );
    },
    setCategoryEnabled(category, enabled) {
      setState((s) => ({
        learning: {
          ...s.learning,
          disabledCategories: enabled
            ? s.learning.disabledCategories.filter((c) => c !== category)
            : [...new Set([...s.learning.disabledCategories, category])],
        },
      }));
    },
    clearCategory(category) {
      const s = getState();
      const remaining = s.memories.filter((m) => m.category !== category);
      setState({ memories: remaining });
      log("memory", b("You cleared a memory category.", "Vaciaste una categoría de memoria."));
      return s.memories.length - remaining.length;
    },
    deleteAll() {
      setState({ memories: [], memorySuggestions: [] });
      log(
        "memory",
        b("You deleted all stored intelligence.", "Eliminaste toda la inteligencia almacenada."),
      );
    },
    exportData() {
      const s = getState();
      const data = {
        exportedAt: nowIso(),
        notice:
          "TRINITY ONE demonstration export. Fictional sample data plus anything you typed in this browser.",
        customer: s.customer,
        assistant: s.assistant,
        preferences: s.preferences,
        memories: s.memories,
        memorySuggestions: s.memorySuggestions,
        workspaceItems: s.items,
        businesses: s.businesses,
        automations: s.automations,
        conversations: s.conversations,
        activity: s.activity,
      };
      return { filename: "trinity-one-export.json", content: JSON.stringify(data, null, 2) };
    },
    move(id, scope) {
      const s = getState();
      // Only workspaces the plan includes can receive a memory, and only when the customer asks.
      const allowed =
        scope === "personal" ||
        s.businesses.slice(0, maxBusinesses(s.license.tier)).some((x) => x.id === scope);
      if (!allowed) return fail(LOCKED_ERROR);
      setState({
        memories: patchList(s.memories, id, (m) => ({ ...m, scope, updatedAt: nowIso() })),
      });
      log(
        "memory",
        b("You moved a memory to another workspace.", "Moviste un recuerdo a otro espacio."),
        "customer",
        scope,
      );
      return done;
    },
    review(id) {
      setState((s) => ({ memories: patchList(s.memories, id, (m) => reviewMemory(m, nowIso())) }));
    },
    setSensitive(id, sensitive) {
      setState((s) => ({ memories: patchList(s.memories, id, (m) => ({ ...m, sensitive })) }));
    },
  },

  workspace: {
    setContext(context, options) {
      const s = getState();
      if (context.mode === "business") {
        if (!hasFeature(s.license.tier, "workspace.business")) return fail(LOCKED_ERROR);
        const allowed = s.businesses
          .slice(0, maxBusinesses(s.license.tier))
          .some((x) => x.id === context.businessId);
        if (!allowed) return fail(LOCKED_ERROR);
      }
      // A conversation belongs to one context: switching starts from a clean thread.
      setState(
        options?.keepConversation
          ? { context }
          : { context, activeConversationId: null, pulse: "idle" },
      );
      return done;
    },
    addItem: (input) => addItem(input),
    updateItem(id, patch) {
      setState((s) => ({ items: patchList(s.items, id, (i) => ({ ...i, ...patch })) }));
    },
    removeItem(id) {
      setState((s) => ({ items: s.items.filter((i) => i.id !== id) }));
    },
    moveItem(id, direction) {
      const s = getState();
      const me = s.items.find((i) => i.id === id);
      if (!me) return;
      const peers = s.items
        .filter((i) => i.scope === me.scope && i.category === me.category && i.status === me.status)
        .sort((a, c) => a.order - c.order);
      const other = peers[peers.findIndex((p) => p.id === id) + direction];
      if (!other) return;
      setState({
        items: s.items.map((i) =>
          i.id === me.id
            ? { ...i, order: other.order }
            : i.id === other.id
              ? { ...i, order: me.order }
              : i,
        ),
      });
    },
    setCategoryHidden(key, hidden) {
      setState((s) => ({
        hiddenCategories: hidden
          ? [...new Set([...s.hiddenCategories, key])]
          : s.hiddenCategories.filter((k) => k !== key),
      }));
    },
    addBusiness(input) {
      const s = getState();
      if (s.businesses.length >= maxBusinesses(s.license.tier)) return fail(LOCKED_ERROR);
      const business = { id: uid("biz"), ...input };
      setState({ businesses: [...s.businesses, business] });
      log(
        "setting",
        b(
          `Business workspace “${input.name}” created.`,
          `Espacio de negocio «${input.name}» creado.`,
        ),
        "customer",
        business.id,
      );
      return ok(business);
    },
    updateBusiness(id, patch) {
      setState((s) => ({ businesses: patchList(s.businesses, id, (x) => ({ ...x, ...patch })) }));
    },
    removeBusiness(id) {
      // Everything stored for the business goes with it; other scopes are untouched.
      setState((s) => ({
        businesses: s.businesses.filter((x) => x.id !== id),
        items: s.items.filter((i) => i.scope !== id),
        memories: s.memories.filter((m) => m.scope !== id),
        memorySuggestions: s.memorySuggestions.filter((m) => m.scope !== id),
        insights: s.insights.filter((i) => i.scope !== id),
        automations: s.automations.filter((a) => a.scope !== id),
        executions: s.executions.filter((e) => e.scope !== id),
        approvals: s.approvals.filter((a) => a.scope !== id),
        context: s.context.businessId === id ? { mode: "personal", businessId: null } : s.context,
      }));
    },
  },

  automation: {
    preview: (prompt, lang) => parseAutomation(prompt, lang),
    save(draft, scope) {
      const s = getState();
      if (!hasFeature(s.license.tier, "automation.builder")) return fail(LOCKED_ERROR);
      const automation: Automation = { ...draft, id: uid("a"), scope, enabled: false };
      setState({ automations: [automation, ...s.automations] });
      track("routine_created");
      log(
        "action",
        b(
          `Automation “${draft.name}” saved (disabled until you turn it on).`,
          `Automatización «${draft.name}» guardada (desactivada hasta que la actives).`,
        ),
        "customer",
        scope,
      );
      return ok(automation);
    },
    update(id, patch) {
      setState((s) => ({ automations: patchList(s.automations, id, (a) => ({ ...a, ...patch })) }));
    },
    setEnabled(id, enabled) {
      const s = getState();
      if (enabled) {
        if (s.paused) return fail(PAUSED_ERROR);
        const count = s.automations.filter((a) => a.enabled && a.id !== id).length;
        if (!canAddRoutine(s.license.tier, count)) return fail(LOCKED_ERROR);
      }
      setState({ automations: patchList(s.automations, id, (a) => ({ ...a, enabled })) });
      return done;
    },
    duplicate(id) {
      const s = getState();
      const source = s.automations.find((a) => a.id === id);
      if (!source) return fail("missing");
      const { lastTest: _lastTest, ...rest } = source;
      const copy: Automation = {
        ...rest,
        id: uid("a"),
        enabled: false,
        name: `${source.name} (copy)`,
      };
      setState({ automations: [copy, ...s.automations] });
      return ok(copy);
    },
    remove(id) {
      setState((s) => ({
        automations: s.automations.filter((a) => a.id !== id),
        executions: s.executions.filter((e) => e.automationId !== id),
      }));
    },
    async test(id, onStep) {
      const s = getState();
      const automation = s.automations.find((a) => a.id === id);
      if (!automation) return fail("missing");
      if (s.paused) return fail(PAUSED_ERROR);
      setState({ pulse: "executing" });
      for (let i = 0; i < automation.steps.length; i += 1) {
        onStep(i);
        await wait(700);
        if (getState().paused) {
          setState({ pulse: "idle" });
          return fail(PAUSED_ERROR);
        }
      }
      onStep(automation.steps.length);
      const at = nowIso();
      setState((cur) => ({
        pulse: "completed",
        automations: patchList(cur.automations, id, (a) => ({ ...a, lastTest: at })),
        executions: [
          {
            id: uid("e"),
            automationId: id,
            status: "completed",
            scope: automation.scope,
            at,
            simulated: true,
            title: automation.name,
            detail: b(
              "Test run: every step was simulated. No external service was contacted.",
              "Ejecución de prueba: todos los pasos fueron simulados. No se contactó con ningún servicio externo.",
            ),
          },
          ...cur.executions,
        ],
      }));
      setTimeout(() => {
        if (getState().pulse === "completed") setState({ pulse: "idle" });
      }, 2400);
      return done;
    },
    setExecutionStatus(id, status) {
      if (status === "active" && getState().paused) return fail(PAUSED_ERROR);
      setState((s) => ({ executions: patchList(s.executions, id, (e) => ({ ...e, status })) }));
      return done;
    },
    retryExecution(id) {
      if (getState().paused) return fail(PAUSED_ERROR);
      setState((s) => ({
        executions: patchList(s.executions, id, (e) => ({
          ...e,
          status: "scheduled",
          at: nowIso(),
          detail: b(
            "Queued again by you. In the demonstration it will not actually run.",
            "Puesto en cola de nuevo por ti. En la demostración no se ejecutará realmente.",
          ),
        })),
      }));
      return done;
    },
  },

  approvals: {
    request(input) {
      const approval = { ...input, id: uid("ap"), status: "pending" as const, createdAt: nowIso() };
      setState((s) => ({ approvals: [approval, ...s.approvals] }));
      return approval;
    },
    approve(id) {
      const s = getState();
      const approval = s.approvals.find((a) => a.id === id);
      if (!approval) return fail("missing");
      const gate = canExecute({
        paused: s.paused,
        kind: approval.kind,
        mode: s.preferences.autonomy,
        approved: true,
      });
      if (s.approvals.every((a) => a.status === "pending")) track("first_task_completed");
      if (!gate.allowed) return fail(PAUSED_ERROR);
      setState({
        approvals: patchList(s.approvals, id, (a) => ({ ...a, status: "approved" })),
        pulse: s.pulse === "awaiting_approval" ? "completed" : s.pulse,
      });
      if (approval.kind === "organize" && approval.id === "ap3") {
        addItem({
          scope: approval.scope,
          category: "calendar",
          title: localize(
            { en: "Two calls — 30 minutes", es: "Dos llamadas — 30 minutos" },
            s.preferences.language,
          ),
          date: new Date(Date.now() + 24 * 3600000).toISOString(),
        });
      }
      log(
        "approval",
        b(
          "You approved an action. Demonstration: nothing was carried out outside the app.",
          "Aprobaste una acción. Demostración: no se realizó nada fuera de la app.",
        ),
        "customer",
        approval.scope,
      );
      setTimeout(() => {
        if (getState().pulse === "completed") setState({ pulse: "idle" });
      }, 2400);
      return done;
    },
    decline(id) {
      setState((s) => ({
        approvals: patchList(s.approvals, id, (a) => ({ ...a, status: "declined" })),
        pulse: s.pulse === "awaiting_approval" ? "idle" : s.pulse,
      }));
      log(
        "approval",
        b("You declined an action. Nothing was done.", "Rechazaste una acción. No se hizo nada."),
      );
    },
  },

  insights: {
    approve(id) {
      const s = getState();
      const insight = s.insights.find((i) => i.id === id);
      if (!insight) return fail("missing");
      if (!hasFeature(s.license.tier, "insights.proactive")) return fail(LOCKED_ERROR);
      if (s.paused) return fail(PAUSED_ERROR);
      setState({ insights: patchList(s.insights, id, (i) => ({ ...i, status: "approved" })) });
      // Approving a suggestion never skips the safeguard for the action it leads to.
      if (
        insight.approvalRequired ||
        requiresApproval(
          "organize",
          s.preferences.autonomy,
          s.assistant.calibration.neverWithoutAsking,
        )
      ) {
        demoServices.approvals.request({
          kind: insight.approvalRequired ? "message" : "organize",
          scope: insight.scope,
          title: insight.action,
          destination: b("Prepared inside Trinity first", "Se prepara primero dentro de Trinity"),
          shared: b(
            "Nothing leaves Trinity until you approve the final step.",
            "Nada sale de Trinity hasta que apruebes el paso final.",
          ),
          consequences: insight.benefit,
          reversible: true,
        });
      } else {
        addItem({
          scope: insight.scope,
          category: "tasks",
          title: localize(insight.action, s.preferences.language),
        });
      }
      log(
        "approval",
        b("You accepted a suggestion.", "Aceptaste una sugerencia."),
        "customer",
        insight.scope,
      );
      return done;
    },
    dismiss(id) {
      setState((s) => ({
        insights: patchList(s.insights, id, (i) => ({ ...i, status: "dismissed" })),
      }));
      log(
        "learning",
        b(
          "You dismissed a suggestion. Trinity will suggest this less often.",
          "Descartaste una sugerencia. Trinity lo sugerirá con menos frecuencia.",
        ),
      );
    },
    postpone(id) {
      demoServices.insights.snooze(id, 24);
    },
    snooze(id, hours) {
      const until = new Date(Date.now() + hours * 3600000).toISOString();
      setState((s) => ({
        insights: patchList(s.insights, id, (i) => ({
          ...i,
          status: "postponed",
          snoozedUntil: until,
        })),
      }));
    },
    toTask(id) {
      const s = getState();
      const insight = s.insights.find((i) => i.id === id);
      if (!insight) return fail("missing");
      if (!tierHas(s.license.tier, "insights.proactive")) return fail(LOCKED_ERROR);
      addItem({
        scope: insight.scope,
        category: "tasks",
        title: localize(insight.action, s.preferences.language),
      });
      setState((cur) => ({
        insights: patchList(cur.insights, id, (i) => ({ ...i, status: "approved" })),
      }));
      log(
        "action",
        b("You turned a suggestion into a task.", "Convertiste una sugerencia en una tarea."),
        "customer",
        insight.scope,
      );
      return done;
    },
    toAutomation(id) {
      const s = getState();
      const insight = s.insights.find((i) => i.id === id);
      if (!insight) return fail("missing");
      if (!tierHas(s.license.tier, "automation.builder")) return fail(LOCKED_ERROR);
      const lang = s.preferences.language;
      const action = localize(insight.action, lang).replace(/[.]+$/, "");
      return ok({
        prompt:
          lang === "es"
            ? `Cada lunes a las 9, ${action.charAt(0).toLowerCase()}${action.slice(1)}.`
            : `Every Monday at 9 AM, ${action.charAt(0).toLowerCase()}${action.slice(1)}.`,
      });
    },
  },

  integrations: {
    async connect(id) {
      const s = getState();
      const integration = s.integrations.find((i) => i.id === id);
      if (!integration || integration.state === "planned") return fail("unavailable");
      if (!tierIncludes(s.license.tier, integration.minTier)) return fail(LOCKED_ERROR);
      await wait(900);
      // lastSync stays empty: no real synchronization has happened.
      setState((cur) => ({
        integrations: patchList(cur.integrations, id, (i) => ({
          ...i,
          state: "connected",
          lastSync: null,
        })),
      }));
      log(
        "setting",
        b(
          `${integration.name} marked as connected (demonstration only).`,
          `${integration.name} marcado como conectado (solo demostración).`,
        ),
      );
      return ok({ simulated: true });
    },
    disconnect(id) {
      setState((s) => ({
        integrations: patchList(s.integrations, id, (i) => ({
          ...i,
          state: "disconnected",
          lastSync: null,
        })),
      }));
    },
    simulateExpiry(id) {
      setState((s) => ({
        integrations: patchList(s.integrations, id, (i) =>
          i.state === "connected" ? { ...i, state: "expired" } : i,
        ),
      }));
    },
  },

  providers: {
    async connect(id) {
      const provider = getState().providers.find((p) => p.id === id);
      if (!provider || provider.availability === "planned") return fail("unavailable");
      setState((s) => ({
        providers: patchList(s.providers, id, (p) => ({ ...p, state: "connecting" })),
      }));
      track("provider_connection_initiated", { provider: id });
      await wait(1100);
      setState((s) => ({
        providers: patchList(s.providers, id, (p) => ({ ...p, state: "connected" })),
        providerConfig: s.providerConfig.primary
          ? s.providerConfig
          : { ...s.providerConfig, primary: id, model: provider.models[0] ?? null },
      }));
      track("provider_connection_confirmed", { provider: id });
      log(
        "setting",
        b(
          `${provider.name} shown as connected (demonstration state, no credential stored).`,
          `${provider.name} se muestra como conectado (estado de demostración, sin credencial almacenada).`,
        ),
      );
      return ok({ simulated: true });
    },
    disconnect(id) {
      setState((s) => ({
        providers: patchList(s.providers, id, (p) => ({ ...p, state: "not_connected" })),
        providerConfig: {
          ...s.providerConfig,
          primary: s.providerConfig.primary === id ? null : s.providerConfig.primary,
          model: s.providerConfig.primary === id ? null : s.providerConfig.model,
          fallback: s.providerConfig.fallback === id ? null : s.providerConfig.fallback,
        },
      }));
    },
    setDemoState(id, state) {
      setState((s) => ({ providers: patchList(s.providers, id, (p) => ({ ...p, state })) }));
    },
    configure(patch) {
      setState((s) => ({ providerConfig: { ...s.providerConfig, ...patch } }));
    },
  },

  health: {
    snapshot() {
      const s = getState();
      const primary = s.providers.find((p) => p.id === s.providerConfig.primary);
      const connected = s.integrations.filter((i) => i.state === "connected").length;
      const expired = s.integrations.filter((i) => i.state === "expired").length;
      const failed =
        s.executions.filter((e) => e.status === "failed").length +
        s.actions.filter((a) => a.status === "failed").length;
      const held = deliverInsights(s.insights, s.preferences.notifications, new Date()).filter(
        (d) => d.delivery !== "show",
      ).length;
      const rows: HealthRow[] = [
        s.paused
          ? {
              id: "assistant",
              level: "off",
              label: b("Assistant availability", "Disponibilidad del asistente"),
              detail: b(
                "Emergency pause is on. Nothing will run until you resume.",
                "La pausa de emergencia está activa. Nada se ejecutará hasta que reanudes.",
              ),
              to: "/privacy",
            }
          : {
              id: "assistant",
              level: "ok",
              label: b("Assistant availability", "Disponibilidad del asistente"),
              detail: b(
                "The demonstration assistant is responding.",
                "El asistente de demostración responde.",
              ),
            },
        primary && primary.state === "connected"
          ? {
              id: "provider",
              level: "ok",
              label: b("AI provider", "Proveedor de IA"),
              detail: b(
                `${primary.name} — demonstration connection, no live model.`,
                `${primary.name} — conexión de demostración, sin modelo real.`,
              ),
              to: "/connections",
            }
          : primary
            ? {
                id: "provider",
                level: "attention",
                label: b("AI provider", "Proveedor de IA"),
                detail: b(
                  `${primary.name} needs attention. Replies stay scripted meanwhile.`,
                  `${primary.name} necesita atención. Mientras tanto las respuestas son guionizadas.`,
                ),
                to: "/connections",
              }
            : {
                id: "provider",
                level: "off",
                label: b("AI provider", "Proveedor de IA"),
                detail: b(
                  "No provider connected. Replies are scripted demonstrations.",
                  "Ningún proveedor conectado. Las respuestas son demostraciones guionizadas.",
                ),
                to: "/connections",
              },
        {
          id: "integrations",
          level: expired > 0 ? "attention" : connected > 0 ? "ok" : "off",
          label: b("Integrations", "Integraciones"),
          detail:
            expired > 0
              ? b(
                  `${expired} connection(s) need to be renewed.`,
                  `${expired} conexión(es) deben renovarse.`,
                )
              : connected > 0
                ? b(
                    `${connected} shown as connected (demonstration).`,
                    `${connected} mostradas como conectadas (demostración).`,
                  )
                : b("Nothing connected yet.", "Aún no hay nada conectado."),
          to: "/connections",
        },
        {
          id: "workflows",
          level: failed > 0 ? "attention" : "ok",
          label: b("Workflows", "Flujos de trabajo"),
          detail:
            failed > 0
              ? b(
                  `${failed} sample run(s) failed and can be retried.`,
                  `${failed} ejecución(es) de ejemplo fallaron y pueden reintentarse.`,
                )
              : b("No failed runs.", "Sin ejecuciones fallidas."),
          to: "/actions",
        },
        {
          id: "memory",
          level: s.learning.paused ? "attention" : "ok",
          label: b("Memory", "Memoria"),
          detail: s.learning.paused
            ? b(
                "Learning is paused. Existing memories are kept.",
                "El aprendizaje está en pausa. Los recuerdos existentes se conservan.",
              )
            : b(
                `${s.memories.filter((m) => !m.archived).length} memories stored in this browser.`,
                `${s.memories.filter((m) => !m.archived).length} recuerdos guardados en este navegador.`,
              ),
          to: "/brain",
        },
        {
          id: "routines",
          level: s.automations.some((a) => a.enabled) ? "ok" : "off",
          label: b("Scheduled routines", "Rutinas programadas"),
          detail: b(
            `${s.automations.filter((a) => a.enabled).length} routine(s) switched on. In the demonstration they do not run on a schedule.`,
            `${s.automations.filter((a) => a.enabled).length} rutina(s) activadas. En la demostración no se ejecutan según un horario.`,
          ),
          to: "/actions",
        },
        {
          id: "suggestions",
          level: held > 0 ? "attention" : "ok",
          label: b("Proactive suggestions", "Sugerencias proactivas"),
          detail:
            held > 0
              ? b(
                  `${held} suggestion(s) are being held by your quiet hours, limits or settings.`,
                  `${held} sugerencia(s) están retenidas por tus horas de silencio, límites o ajustes.`,
                )
              : b("Nothing is being held back.", "No hay nada retenido."),
          to: "/notifications",
        },
        {
          id: "recovery",
          level: s.recoveryEvents.some((e) => e.status === "needs_customer") ? "attention" : "ok",
          label: b("Recovery attempts", "Intentos de recuperación"),
          detail: b(
            `${s.recoveryEvents.filter((e) => e.status === "needs_customer").length} need your attention. Retries: ${s.recovery.retryFailed ? `up to ${s.recovery.maxRetries}` : "off"}.`,
            `${s.recoveryEvents.filter((e) => e.status === "needs_customer").length} necesitan tu atención. Reintentos: ${s.recovery.retryFailed ? `hasta ${s.recovery.maxRetries}` : "desactivados"}.`,
          ),
        },
        {
          id: "background",
          level: "off",
          label: b("Background service", "Servicio en segundo plano"),
          detail: b(
            "Not available in this release. Nothing runs while the app is closed.",
            "No disponible en esta versión. Nada se ejecuta con la app cerrada.",
          ),
        },
        {
          id: "sync",
          level: "off",
          label: b("Last synchronization", "Última sincronización"),
          detail: b(
            "No real synchronization has happened. Data lives only in this browser.",
            "No ha habido ninguna sincronización real. Los datos solo están en este navegador.",
          ),
        },
      ];
      return rows;
    },
  },

  safety: {
    setBoundaries(patch) {
      setState((s) => ({ boundaries: { ...s.boundaries, ...patch } }));
    },
    setPaused(paused) {
      setState((s) => ({
        paused,
        pulse: paused ? "offline" : "idle",
        executions: paused
          ? s.executions.map((e) =>
              e.status === "active" ? { ...e, status: "paused" as const } : e,
            )
          : s.executions,
      }));
      log(
        "safety",
        paused
          ? b(
              "Emergency pause turned on. All autonomous activity stopped.",
              "Pausa de emergencia activada. Toda la actividad autónoma se detuvo.",
            )
          : b("Emergency pause turned off.", "Pausa de emergencia desactivada."),
      );
    },
  },

  notifications: {
    markRead(id) {
      setState((s) => ({
        notifications: patchList(s.notifications, id, (n) => ({ ...n, read: true })),
      }));
    },
    markAllRead() {
      setState((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
    },
    clear() {
      setState({ notifications: [] });
    },
  },

  commands,
  execution,
  checkout,
  enhancements,
  recovery,
  analytics,
};
