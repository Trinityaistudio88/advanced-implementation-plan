/**
 * Production adapter for everything the TRINITY backend can do today. Anything it cannot
 * do yet refuses openly: a simulated success on a live account would be a false record.
 */
import { disablePush } from "../push";
import { parseSafetyCommand, type SafetyCommand } from "@/domain/safety-commands";
import { toast } from "sonner";
import { buildChatPrompt } from "@/domain/live-chat";
import { PERSONAL_SCOPE, type MemoryRecord, type Message, type Tier } from "@/domain/types";
import type { WorkspaceItem } from "@/domain/types";
import { localize } from "@/i18n";
import type { Result, Services } from "@/services/contracts";
import { demoServices } from "@/services/demo";
import { createSeed } from "@/store/seed";
import { enterLive, getState, isLive, nowIso, setState, uid } from "@/store/store";
import { callApi } from "../api";

export const LIVE_BUSINESS_ID = "business";
const b = (en: string, es: string) => ({ en, es });
const say = (text: { en: string; es: string }) => localize(text, getState().preferences.language);

const UNAVAILABLE = b(
  "Not connected to your server yet. Nothing was changed.",
  "Aún no está conectado a tu servidor. No se cambió nada.",
);
const SAVE_FAILED = b("Your server did not accept the change.", "Tu servidor no aceptó el cambio.");
const CHAT_ERRORS: Record<string, { en: string; es: string }> = {
  inference_not_configured: b(
    "No AI model is connected yet. Add a provider key or configure the server model.",
    "Aún no hay un modelo de IA conectado. Añade una clave de proveedor o configura el modelo del servidor.",
  ),
  daily_quota_exceeded: b(
    "You reached today's AI request limit.",
    "Alcanzaste el límite diario de solicitudes de IA.",
  ),
  not_authorized: b(
    "An active plan and an unpaused workspace are required.",
    "Se requiere un plan activo y un espacio sin pausa.",
  ),
};
const CHAT_FAILED = b(
  "The model could not answer. Nothing was executed.",
  "El modelo no pudo responder. No se ejecutó nada.",
);

const unavailable = () => {
  toast(say(UNAVAILABLE));
};
const refuse = <T = void>(): Result<T> => {
  unavailable();
  return { ok: false, error: "live_unavailable" };
};
const failed = () => {
  toast.error(say(SAVE_FAILED));
};

function memoryRecord(id: string, content: string, at: string): MemoryRecord {
  return {
    id,
    category: "preference",
    content,
    scope: PERSONAL_SCOPE,
    status: "confirmed",
    provenance: "user_supplied",
    sensitive: false,
    consent: "explicit",
    retention: "until_deleted",
    reviewedAt: at,
    confidence: "high",
    source: b("Saved on your server", "Guardado en tu servidor"),
    updatedAt: at,
    archived: false,
  };
}

type ServerItem = {
  id: string;
  scope: string;
  kind: string;
  title: string;
  due_at: string | null;
  completed_at: string | null;
};

/** Reads the signed-in account. Returns false (and changes nothing) without a session. */
export async function connectLive(): Promise<boolean> {
  let me;
  try {
    me = await callApi("me");
  } catch {
    return false;
  }
  const tier = (me.tier ?? "essential") as Tier;
  const readable = Boolean(me.tier) && !me.paused;
  const [memory, operations] = readable
    ? await Promise.all([callApi("memory"), callApi("operations")]).catch(() => [null, null])
    : [null, null];
  if (!isLive()) {
    const clean = createSeed(nowIso());
    const local = getState();
    enterLive({
      ...clean,
      // A signed-in account is never sent through the demonstration onboarding.
      onboarded: true,
      signedIn: true,
      preferences: local.preferences,
      assistant: local.assistant,
      customer: { ...clean.customer, email: String(me.email ?? "") },
      businesses:
        tier === "essential"
          ? []
          : [{ id: LIVE_BUSINESS_ID, name: "Business", industry: "", description: "" }],
      memories: [],
      memorySuggestions: [],
      items: [],
      insights: [],
      automations: [],
      executions: [],
      approvals: [],
      notifications: [],
      devices: [],
      recoveryEvents: [],
      activity: [],
      integrations: clean.integrations.map((i) =>
        i.state === "planned" ? i : { ...i, state: "disconnected" },
      ),
    });
  }
  setState((s) => ({
    paused: Boolean(me.paused),
    license: { ...s.license, tier, key: "", status: me.tier ? "active" : "pending" },
    ...(memory
      ? {
          memories: (memory.records as { id: string; content: string; created_at: string }[]).map(
            (r) => memoryRecord(r.id, r.content, new Date(r.created_at).toISOString()),
          ),
        }
      : {}),
    ...(operations
      ? {
          items: (operations.items as ServerItem[]).map((item, order): WorkspaceItem => ({
            id: item.id,
            scope: item.scope === "business" ? LIVE_BUSINESS_ID : PERSONAL_SCOPE,
            category: item.kind === "goal" ? "goals" : "tasks",
            title: item.title,
            status: item.completed_at ? "done" : "open",
            order,
            ...(item.due_at ? { date: new Date(item.due_at).toISOString() } : {}),
          })),
        }
      : {}),
  }));
  return true;
}

function append(conversationId: string, message: Message) {
  setState((s) => ({
    conversations: s.conversations.map((c) =>
      c.id === conversationId
        ? {
            ...c,
            title: c.title || (message.role === "user" ? message.text.slice(0, 48) : ""),
            updatedAt: message.createdAt,
            messages: [...c.messages, message],
          }
        : c,
    ),
  }));
}

/** Returns the reply for a recognized safety command, after the server has carried it out. */
async function runSafetyCommand(command: SafetyCommand): Promise<string> {
  try {
    if (command === "stop_actions") {
      await callApi("actions/stop", { stopped: true });
      return say(b("All actions are stopped.", "Todas las acciones están detenidas."));
    }
    const { missions } = await callApi("workforce");
    const running = (missions as { id: string; status: string }[]).filter((m) =>
      ["queued", "running", "verifying", "correcting"].includes(m.status),
    );
    for (const m of running) await callApi(`workforce/missions/${m.id}/pause`, {});
    return say(b(`Missions paused: ${running.length}.`, `Misiones pausadas: ${running.length}.`));
  } catch {
    return say(
      b(
        "That did not work. Use the controls on screen.",
        "No funcionó. Usa los controles de la pantalla.",
      ),
    );
  }
}

const assistant: Services["assistant"] = {
  ...demoServices.assistant,
  async send({ text, onDelta, signal, attachments }) {
    const active = getState().activeConversationId;
    const id =
      getState().conversations.find((c) => c.id === active)?.id ??
      demoServices.assistant.startConversation();
    const history = getState().conversations.find((c) => c.id === id)?.messages ?? [];
    append(id, { id: uid("ms"), role: "user", text, simulated: false, createdAt: nowIso() });
    if (attachments?.length)
      toast(
        say(
          b(
            "Attached files are not sent. Use document intelligence in Actions.",
            "Los archivos adjuntos no se envían. Usa la inteligencia de documentos en Acciones.",
          ),
        ),
      );
    setState({ pulse: "processing" });
    let reply: string;
    const command = parseSafetyCommand(text);
    try {
      // Memory is never attached silently; the customer selects it in the live workspace.
      reply = command
        ? await runSafetyCommand(command)
        : String(
            (
              await callApi("intelligence/chat", {
                requestId: crypto.randomUUID(),
                prompt: buildChatPrompt(history, text),
              })
            ).text,
          );
    } catch (e) {
      reply = say(CHAT_ERRORS[e instanceof Error ? e.message : ""] ?? CHAT_FAILED);
    }
    setState({ pulse: "idle" });
    if (signal?.aborted) return null;
    onDelta(reply);
    const message: Message = {
      id: uid("ms"),
      role: "assistant",
      text: reply,
      simulated: false,
      createdAt: nowIso(),
    };
    append(id, message);
    return message;
  },
};

/** Optimistic delete with restore, so a refused request never looks like a deletion. */
function removeMemory(id: string) {
  const record = getState().memories.find((m) => m.id === id);
  if (!record) return;
  setState((s) => ({ memories: s.memories.filter((m) => m.id !== id) }));
  void callApi("memory", { id }, "DELETE").catch(() => {
    setState((s) => ({ memories: [record, ...s.memories] }));
    failed();
  });
}

const storeMemory = (content: string) =>
  callApi("memory", { content, consent: true, sensitive: false });

const memory: Services["memory"] = {
  ...demoServices.memory,
  add({ content, scope }) {
    // Server memory is personal only; accepting business text would mix the two scopes.
    if (scope !== PERSONAL_SCOPE) return refuse<MemoryRecord>();
    const record = memoryRecord(uid("m"), content, nowIso());
    setState((s) => ({ memories: [record, ...s.memories] }));
    void storeMemory(content).then(
      (saved) =>
        setState((s) => ({
          memories: s.memories.map((m) => (m.id === record.id ? { ...m, id: saved.id } : m)),
        })),
      () => {
        setState((s) => ({ memories: s.memories.filter((m) => m.id !== record.id) }));
        failed();
      },
    );
    return { ok: true, value: record };
  },
  edit(id, content) {
    // The API has no update: the replacement is stored before the old record is removed.
    void storeMemory(content).then((saved) => {
      setState((s) => ({ memories: [memoryRecord(saved.id, content, nowIso()), ...s.memories] }));
      removeMemory(id);
    }, failed);
  },
  remove: removeMemory,
  reject: removeMemory,
  clearCategory(category) {
    const matching = getState().memories.filter((m) => m.category === category);
    matching.forEach((m) => removeMemory(m.id));
    return matching.length;
  },
  deleteAll() {
    getState().memories.forEach((m) => removeMemory(m.id));
  },
  archive: unavailable,
  setSensitive: unavailable,
  move: () => refuse(),
  acceptSuggestion: () => refuse(),
};

const workspace: Services["workspace"] = {
  ...demoServices.workspace,
  addItem(input) {
    const item = demoServices.workspace.addItem(input);
    const drop = () => setState((s) => ({ items: s.items.filter((i) => i.id !== item.id) }));
    if (input.category !== "tasks" && input.category !== "goals") {
      drop();
      unavailable();
      return item;
    }
    const kind = input.category === "goals" ? "goal" : "task";
    void (async () => {
      const planned = await callApi("operations/plan", {
        requestId: crypto.randomUUID(),
        command: `${kind}: ${input.title}`.slice(0, 400),
        scope: input.scope === PERSONAL_SCOPE ? "personal" : "business",
        dueAt: input.date ? new Date(input.date).toISOString() : null,
      });
      // Typing the item and pressing add is the customer's approval of exactly this plan.
      const done = await callApi("operations/decision", { id: planned.plan.id, approve: true });
      setState((s) => ({
        items: s.items.map((i) => (i.id === item.id ? { ...i, id: done.itemId } : i)),
      }));
    })().catch(() => {
      drop();
      failed();
    });
    return item;
  },
  updateItem(id, patch) {
    if (patch.status !== "done" || Object.keys(patch).length !== 1) return unavailable();
    demoServices.workspace.updateItem(id, patch);
    void callApi("operations/complete", { id }).catch(() => {
      demoServices.workspace.updateItem(id, { status: "open" });
      failed();
    });
  },
  removeItem: unavailable,
  moveItem: unavailable,
  addBusiness: () => refuse(),
  updateBusiness: unavailable,
  removeBusiness: unavailable,
};

export const liveServices: Services = {
  ...demoServices,
  assistant,
  memory,
  workspace,
  auth: {
    ...demoServices.auth,
    async signOut() {
      try {
        await disablePush();
        await callApi("auth/logout", {});
        // A full reload is the simplest proof that no account data survives in memory.
        window.location.assign("/");
      } catch {
        failed();
      }
    },
    async deleteAccount() {
      unavailable();
    },
    async removeDevice() {
      unavailable();
    },
  },
  safety: {
    ...demoServices.safety,
    setPaused(paused) {
      const before = getState().paused;
      setState({ paused });
      void callApi("guardian/pause", { paused }).then(
        () => void connectLive(),
        () => {
          setState({ paused: before });
          failed();
        },
      );
    },
  },
  license: {
    activate: async () => refuse(),
    recover: async () => refuse(),
    async changeTier() {
      unavailable();
      return getState().license;
    },
  },
  automation: {
    ...demoServices.automation,
    save: () => refuse(),
    update: unavailable,
    setEnabled: () => refuse(),
    duplicate: () => refuse(),
    remove: unavailable,
    test: async () => refuse(),
    setExecutionStatus: () => refuse(),
    retryExecution: () => refuse(),
  },
  approvals: { ...demoServices.approvals, approve: () => refuse() },
  integrations: {
    connect: async () => refuse(),
    disconnect: unavailable,
    simulateExpiry: unavailable,
  },
  providers: {
    ...demoServices.providers,
    connect: async () => refuse(),
    setDemoState: unavailable,
  },
  commands: { ...demoServices.commands, run: async () => refuse() },
  execution: {
    approve: async () => refuse(),
    cancel: () => refuse(),
    retry: async () => refuse(),
  },
  checkout: {
    place: () => refuse(),
    checkPayment: async () => refuse(),
    activateDemo: async () => refuse(),
    cancel: unavailable,
  },
  enhancements: { installTemplate: () => refuse(), setOwned: unavailable },
};
