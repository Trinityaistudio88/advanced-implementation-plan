import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LiveDocumentSearch } from "./LiveDocumentSearch";
import type { DocumentPassage } from "@/domain/document-passage";
import { LiveComposerTools } from "./LiveComposerTools";
import { LiveVoice } from "./LiveVoice";
import { LiveSupport } from "./LiveSupport";
import type { ImageInput } from "@/domain/media";
import { silence, speak, speechLanguage } from "./speech";
import { useI18n } from "@/i18n";
import { LiveAutomation } from "./LiveAutomation";
import { LiveActions } from "./LiveActions";
import { LiveStudio } from "./LiveStudio";
import { LiveCommand } from "./LiveCommand";
import { LiveCapabilities } from "./LiveCapabilities";
import { LiveArtifacts } from "./LiveArtifacts";
import { LiveBudget } from "./LiveBudget";
import { LiveObjectives } from "./LiveObjectives";
import { LiveWorkforce } from "./LiveWorkforce";
import { renewPush } from "./push";
import { LiveCompanion } from "./LiveCompanion";
import { LiveKnowledge, LivePersonalBrief } from "./LiveKnowledge";
import { hasFeature } from "@/domain/entitlements";
import type { Tier } from "@/domain/types";
import { LiveSessions } from "./LiveSessions";
import { disablePush } from "./push";
import { callApi } from "./api";
import { connectLive } from "./live/adapter";
import { LiveAccess } from "./LiveAccess";
import { WorkspaceNavigation } from "./WorkspaceNavigation";
import type { WorkspaceView } from "@/domain/customer-workspace";

type Plan = { id: string; title: string; status: string; scope: string; specialist: string };
type Item = { id: string; title: string; completed_at: string | null; due_at: string | null };
type Snapshot = { plans: Plan[]; items: Item[]; due: Item[] };
type ProviderChoice = {
  provider: string;
  configured: boolean;
  models: string[];
  metadata?: { status: string; model: string; checkedAt: string | null } | null;
};
type CreditBalance = { available: string; held: string; spent: string; shortfall: string };
const referenceUnits = (value: string) => (BigInt(value) / 1000n).toLocaleString();
export function LiveWorkspace({
  view = "overview",
  onSelect,
}: {
  view?: WorkspaceView;
  onSelect?: (view: WorkspaceView) => void;
}) {
  const [localView, setLocalView] = useState<WorkspaceView>("overview");
  const active = onSelect ? view : localView;
  const select = onSelect ?? setLocalView;
  const { t } = useI18n();
  const [state, setState] = useState<
    "loading" | "unavailable" | "signedout" | "inactive" | "ready"
  >("loading");
  const [paused, setPaused] = useState(false);
  const [tier, setTier] = useState<Tier | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>({ plans: [], items: [], due: [] });
  const [command, setCommand] = useState("");
  const [scope, setScope] = useState("personal");
  const [due, setDue] = useState("");
  const [question, setQuestion] = useState("");
  const [passage, setPassage] = useState<DocumentPassage | null>(null);
  const [document, setDocument] = useState<{ name: string; text: string } | null>(null);
  const [image, setImage] = useState<ImageInput | null>(null);
  const [answer, setAnswer] = useState("");
  const [model, setModel] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [providers, setProviders] = useState<ProviderChoice[]>([]);
  const [provider, setProvider] = useState("openai");
  const [apiKey, setApiKey] = useState("");
  const [providerConsent, setProviderConsent] = useState(false);
  const [checkModel, setCheckModel] = useState("");
  const selectedProvider = providers.find((p) => p.provider === provider);
  const selectedCheckModel = selectedProvider?.models.includes(checkModel)
    ? checkModel
    : (selectedProvider?.models[0] ?? "");
  const metadataLabels: Record<string, string> = {
    checking: t("Check pending"),
    available: t("Model metadata accessible"),
    denied: t("Provider denied access"),
    not_found: t("Model not found"),
    limited: t("Provider request limit reached"),
    unavailable: t("Provider check unavailable"),
    invalid_response: t("Provider metadata could not be verified"),
  };
  const [credits, setCredits] = useState<CreditBalance | null>(null);
  const [creditCheckout, setCreditCheckout] = useState(false);
  const [memories, setMemories] = useState<{ id: string; content: string }[]>([]);
  const [memoryIds, setMemoryIds] = useState<string[]>([]);
  const [memoryText, setMemoryText] = useState("");
  const [memoryConsent, setMemoryConsent] = useState(false);
  const [message, setMessage] = useState("");
  async function refresh() {
    try {
      const me = await callApi("me");
      await connectLive();
      setPaused(Boolean(me.paused));
      setTier(me.tier ?? null);
      if (!me.tier || me.paused) {
        setState("inactive");
        return;
      }
      const [operations, intelligence, memory, connections] = await Promise.all([
        callApi("operations"),
        callApi("intelligence"),
        callApi("memory"),
        callApi("connections"),
      ]);
      setSnapshot(operations);
      setProviders(connections.providers ?? []);
      setModels(intelligence.models ?? []);
      setCredits(intelligence.credits ?? null);
      setCreditCheckout(intelligence.creditPackTestAvailable === true);
      setModel((current) =>
        intelligence.models?.includes(current) ? current : intelligence.model,
      );
      setMemories(memory.records);
      setMemoryIds((current) =>
        current.filter((id) => memory.records.some((r: { id: string }) => r.id === id)),
      );
      setState("ready");
    } catch (e) {
      setState(
        e instanceof Error && e.message === "authentication_required" ? "signedout" : "unavailable",
      );
    }
  }
  useEffect(() => {
    if (state === "ready") void renewPush();
  }, [state]);

  useEffect(() => {
    void refresh();
  }, []);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "request_failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="surface mb-6 grid gap-4 p-5" aria-label={t("Live workspace")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t("Live workspace")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Secure server-backed actions, separate from the demonstration.")}
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(refresh)}>
          {t("Refresh")}
        </Button>
      </div>
      {state === "loading" && <p role="status">{t("Checking secure workspace…")}</p>}
      {state === "unavailable" && (
        <p role="status">{t("Live backend unavailable. No action was executed.")}</p>
      )}
      {state === "inactive" && (
        <p role="status">{t("An active license and unpaused workspace are required.")}</p>
      )}
      {(state === "ready" || state === "inactive") && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await callApi("guardian/pause", { paused: !paused });
                setAnswer("");
                setMemoryIds([]);
                setDocument(null);
                setPassage(null);
                setImage(null);
                silence();
                setApiKey("");
                setProviderConsent(false);
                setMemories([]);
                await refresh();
              })
            }
          >
            {paused ? t("Resume workspace") : t("Pause workspace")}
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await disablePush();
                await callApi("auth/logout", {});
                window.location.assign("/");
                setAnswer("");
                setQuestion("");
                setMemories([]);
                setMemoryIds([]);
                setDocument(null);
                setPassage(null);
                setImage(null);
                setApiKey("");
                setProviderConsent(false);
                setMemoryText("");
                setMemoryConsent(false);
                setSnapshot({ plans: [], items: [], due: [] });
                setState("signedout");
              })
            }
          >
            {t("Sign out")}
          </Button>
        </div>
      )}
      {state === "inactive" && <LiveSupport />}
      {state === "inactive" && <LiveSessions />}
      {state === "inactive" && <LiveCompanion paused />}
      {state === "signedout" && <LiveAccess onAuthenticated={refresh} />}
      {state === "ready" && (
        <>
          <WorkspaceNavigation view={active} onSelect={select} />
          {active === "overview" && (
            <>
              <LiveCommand />
              {tier && hasFeature(tier, "insights.proactive") && (
                <LivePersonalBrief onTasks={() => select("tasks")} />
              )}
              <div className="grid gap-2 sm:grid-cols-3">
                <Button variant="outline" onClick={() => select("tasks")}>
                  {t("Pending plans")}:{" "}
                  {snapshot.plans.filter((p) => p.status === "pending").length}
                </Button>
                <Button variant="outline" onClick={() => select("tasks")}>
                  {t("Due now")}: {snapshot.due.length}
                </Button>
                <Button variant="outline" onClick={() => select("tasks")}>
                  {t("Open tasks")}: {snapshot.items.filter((item) => !item.completed_at).length}
                </Button>
              </div>
            </>
          )}
          {active === "tasks" && (
            <>
              <LiveActions />
              <LiveObjectives />
              <div className="grid gap-2">
                <h3 className="font-semibold">{t("Plan an action")}</h3>
                <Input
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  aria-label={t("Command")}
                  placeholder={t("Task: prepare tomorrow's agenda")}
                  maxLength={400}
                />
                <div className="flex flex-wrap gap-2">
                  <select
                    className="rounded-md border bg-background p-2 text-sm"
                    aria-label={t("Workspace scope")}
                    value={scope}
                    onChange={(e) => setScope(e.target.value)}
                  >
                    <option value="personal">{t("Personal")}</option>
                    <option value="business">{t("Business")}</option>
                  </select>
                  <Input
                    className="max-w-64"
                    type="datetime-local"
                    aria-label={t("Due date")}
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                  />
                  <Button
                    disabled={busy || !command.trim()}
                    onClick={() =>
                      void run(async () => {
                        await callApi("operations/plan", {
                          requestId: crypto.randomUUID(),
                          command,
                          scope,
                          dueAt: due ? new Date(due).toISOString() : null,
                        });
                        setCommand("");
                        await refresh();
                      })
                    }
                  >
                    {t("Create plan")}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("Use Task:, Goal: or Reminder:. Reminders require a due date.")}
                </p>
              </div>
              {snapshot.plans
                .filter((p) => p.status === "pending")
                .map((p) => (
                  <div key={p.id} className="rounded-lg border p-3">
                    <p>{p.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.scope} · {p.specialist}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button
                        disabled={busy}
                        size="sm"
                        onClick={() =>
                          void run(async () => {
                            await callApi("operations/decision", { id: p.id, approve: true });
                            await refresh();
                          })
                        }
                      >
                        {t("Approve")}
                      </Button>
                      <Button
                        disabled={busy}
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void run(async () => {
                            await callApi("operations/decision", { id: p.id, approve: false });
                            await refresh();
                          })
                        }
                      >
                        {t("Reject")}
                      </Button>
                    </div>
                  </div>
                ))}
              {snapshot.due.length > 0 && (
                <div role="status">
                  <h3 className="font-semibold">{t("Due now")}</h3>
                  {snapshot.due.map((item) => (
                    <p key={item.id}>{item.title}</p>
                  ))}
                </div>
              )}
              <h3 className="font-semibold">{t("Saved tasks and goals")}</h3>
              {snapshot.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 border-b py-2"
                >
                  <p>{item.title}</p>
                  {item.completed_at ? (
                    <span className="text-xs">{t("Completed")}</span>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await callApi("operations/complete", { id: item.id });
                          await refresh();
                        })
                      }
                    >
                      {t("Mark complete")}
                    </Button>
                  )}
                </div>
              ))}
            </>
          )}
          {active === "automations" && (
            <>
              <LiveWorkforce />
              <LiveStudio />
              <LiveAutomation />
            </>
          )}
          <div
            hidden={active !== "library"}
            className={active === "library" ? "grid gap-4" : "hidden"}
          >
            <LiveArtifacts />
            {active === "library" && tier && hasFeature(tier, "memory.advanced") && (
              <LiveKnowledge
                selectedIds={memoryIds}
                memoryRevision={memories.map((m) => m.id).join(",")}
                onSelect={(id) => {
                  if (memories.some((m) => m.id === id))
                    setMemoryIds((ids) =>
                      ids.includes(id) || ids.length >= 5 ? ids : [...ids, id],
                    );
                }}
              />
            )}
            <section className="grid gap-2 rounded-xl border p-4">
              <h3 className="font-semibold">{t("Personal Brain — live memory")}</h3>
              <Input
                value={memoryText}
                maxLength={12000}
                aria-label={t("Memory to save")}
                onChange={(e) => setMemoryText(e.target.value)}
              />
              <label className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={memoryConsent}
                  onChange={(e) => setMemoryConsent(e.target.checked)}
                />
                {t("Save this nonsensitive personal memory with my consent.")}
              </label>
              <Button
                disabled={busy || !memoryText.trim() || !memoryConsent}
                onClick={() =>
                  void run(async () => {
                    await callApi("memory", {
                      content: memoryText,
                      consent: true,
                      sensitive: false,
                    });
                    setMemoryText("");
                    setMemoryConsent(false);
                    await refresh();
                  })
                }
              >
                {t("Save memory")}
              </Button>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Select up to five saved memories to send with your next AI request. Do not save passwords or sensitive information.",
                )}
              </p>
              {memories.map((m) => (
                <div key={m.id} className="flex items-start justify-between gap-2 border-b py-2">
                  <label className="flex gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={memoryIds.includes(m.id)}
                      disabled={!memoryIds.includes(m.id) && memoryIds.length >= 5}
                      onChange={(e) =>
                        setMemoryIds((ids) =>
                          e.target.checked ? [...ids, m.id] : ids.filter((id) => id !== m.id),
                        )
                      }
                    />
                    <span className="break-all">{m.content}</span>
                  </label>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await callApi("memory", { id: m.id }, "DELETE");
                        await refresh();
                      })
                    }
                  >
                    {t("Delete memory")}
                  </Button>
                </div>
              ))}
            </section>
          </div>
          {active === "control" && (
            <>
              <LiveSessions />
              <LiveCompanion />
              <LiveSupport />
              <LiveBudget />
              {credits && (
                <section className="grid gap-3 rounded-xl border p-4">
                  <h3 className="font-semibold">{t("Intelligence credits — sandbox")}</h3>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-muted-foreground">{t("Available reference units")}</p>
                      <p className="font-semibold">{referenceUnits(credits.available)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">{t("Reserved reference units")}</p>
                      <p className="font-semibold">{referenceUnits(credits.held)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">{t("Consumed reference units")}</p>
                      <p className="font-semibold">{referenceUnits(credits.spent)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">{t("Credit shortfall")}</p>
                      <p className="font-semibold">{referenceUnits(credits.shortfall)}</p>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "Test credits only. Premium paid inference is not enabled. Reference units vary by model.",
                    )}
                  </p>
                  {creditCheckout && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const checkout = await callApi("checkout", {
                            targetTier: null,
                            packs: [],
                            creditPack: true,
                          });
                          const url = new URL(checkout.url);
                          if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com")
                            throw new Error("invalid_checkout_url");
                          window.location.assign(url.href);
                        })
                      }
                    >
                      {t("Test checkout — $69 / 625M reference units")}
                    </Button>
                  )}
                </section>
              )}
            </>
          )}
          {active === "apps" && (
            <>
              <LiveCapabilities />
              <section className="grid gap-3 rounded-xl border p-4">
                <h3 className="font-semibold">{t("Connect your AI provider")}</h3>
                <p className="text-sm text-muted-foreground">
                  {t(
                    "Use a provider API key, not a ChatGPT, Claude or Gemini subscription password.",
                  )}
                </p>
                <select
                  className="rounded-md border bg-background p-2"
                  aria-label={t("AI provider")}
                  value={provider}
                  onChange={(e) => {
                    setProvider(e.target.value);
                    setCheckModel("");
                    setApiKey("");
                    setProviderConsent(false);
                  }}
                >
                  {providers.map((p) => (
                    <option key={p.provider} value={p.provider}>
                      {p.provider === "openai"
                        ? "OpenAI"
                        : p.provider === "anthropic"
                          ? "Claude"
                          : "Gemini"}
                      {p.configured ? " · " + t("Key saved") : ""}
                    </option>
                  ))}
                </select>
                <Input
                  type="password"
                  autoComplete="off"
                  aria-label={t("Provider API key")}
                  value={apiKey}
                  maxLength={512}
                  onChange={(e) => setApiKey(e.target.value)}
                />
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={providerConsent}
                    onChange={(e) => setProviderConsent(e.target.checked)}
                  />
                  {t(
                    "I authorize requests to this provider and understand that it may charge my API account.",
                  )}
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={
                      busy ||
                      !apiKey.trim() ||
                      !providerConsent ||
                      !providers.find((p) => p.provider === provider)?.models.length
                    }
                    onClick={() =>
                      void run(async () => {
                        const secret = apiKey;
                        setApiKey("");
                        setProviderConsent(false);
                        await callApi("connections", { provider, secret, consent: true });
                        setMessage(
                          t("Key saved. Its validity is not verified until a successful request."),
                        );
                        await refresh();
                      })
                    }
                  >
                    {t("Save encrypted key")}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy || !providers.find((p) => p.provider === provider)?.configured}
                    onClick={() =>
                      void run(async () => {
                        await callApi("connections", { provider }, "DELETE");
                        setApiKey("");
                        setProviderConsent(false);
                        setAnswer("");
                        await refresh();
                      })
                    }
                  >
                    {t("Disconnect provider")}
                  </Button>
                </div>
                {selectedProvider?.configured && selectedCheckModel && (
                  <div className="grid gap-2 rounded-md border p-3">
                    <h4 className="font-medium">{t("Check provider connection")}</h4>
                    <p className="text-sm text-muted-foreground">
                      {t(
                        "Checks model metadata, not inference, billing or accuracy. No generation request is sent; provider request limits may apply.",
                      )}
                    </p>
                    <select
                      aria-label={t("Model to check")}
                      className="rounded-md border bg-background p-2"
                      disabled={busy}
                      value={selectedCheckModel}
                      onChange={(e) => setCheckModel(e.target.value)}
                    >
                      {selectedProvider.models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="outline"
                      disabled={busy || paused}
                      onClick={() => {
                        if (
                          !window.confirm(
                            t(
                              "Send a read-only model metadata request using your saved provider key?",
                            ),
                          )
                        )
                          return;
                        void run(async () => {
                          await callApi("connections/verify", {
                            provider,
                            model: selectedCheckModel,
                            consent: true,
                          });
                          await refresh();
                        });
                      }}
                    >
                      {t("Verify model metadata")}
                    </Button>
                    {selectedProvider.metadata && (
                      <p role="status" className="text-sm">
                        {selectedProvider.metadata.model} ·{" "}
                        {metadataLabels[selectedProvider.metadata.status] ??
                          t("Provider check unavailable")}
                        {selectedProvider.metadata.checkedAt &&
                          " · " + new Date(selectedProvider.metadata.checkedAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                )}
                {!providers.find((p) => p.provider === provider)?.models.length && (
                  <p className="text-sm text-muted-foreground">
                    {t("Provider not yet available.")}
                  </p>
                )}
              </section>
            </>
          )}
          {active === "assistant" && (
            <>
              <h3 className="font-semibold">{t("Live intelligence")}</h3>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => select("library")}>
                  {t("Choose memories")} ({memoryIds.length}/5)
                </Button>
                <Button variant="outline" size="sm" onClick={() => select("apps")}>
                  {t("Apps and providers")}
                </Button>
              </div>
              {model ? (
                <>
                  <select
                    className="rounded-md border bg-background p-2"
                    aria-label={t("Choose model")}
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  >
                    {(models.length ? models : [model]).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  {model.startsWith("byok/") && (
                    <p className="text-sm text-muted-foreground">
                      {t(
                        "Your request, attachment and selected memories will be sent to the chosen provider. Provider charges may apply.",
                      )}
                    </p>
                  )}
                  <Textarea
                    aria-label={t("Ask a question")}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    maxLength={6000}
                  />
                  {tier && hasFeature(tier, "memory.advanced") && (
                    <LiveDocumentSearch
                      selected={passage}
                      disabled={busy}
                      onSelect={(value) => {
                        setPassage(value);
                        if (value) setDocument(null);
                      }}
                    />
                  )}
                  <LiveComposerTools
                    busy={busy}
                    document={document}
                    onDocument={(value) => {
                      setDocument(value);
                      if (value) setPassage(null);
                    }}
                    image={image}
                    onImage={setImage}
                    onTranscript={(transcript) => {
                      setQuestion((draft) =>
                        (draft ? draft + " " + transcript : transcript).slice(0, 6000),
                      );
                    }}
                  />
                  <LiveVoice
                    disabled={busy}
                    ask={async (prompt, history) =>
                      (
                        await callApi("intelligence/chat", {
                          requestId: crypto.randomUUID(),
                          prompt: prompt.slice(0, 6000),
                          modelId: model,
                          history,
                        })
                      ).text
                    }
                  />
                  <Button
                    disabled={busy || !question.trim()}
                    onClick={() =>
                      void run(async () => {
                        const r = await callApi("intelligence/chat", {
                          requestId: crypto.randomUUID(),
                          prompt: question,
                          modelId: model,
                          memoryIds,
                          documentText: document?.text ?? "",
                          documentRef: passage
                            ? {
                                artifactId: passage.id,
                                version: passage.version,
                                start: passage.start,
                                consent: true,
                              }
                            : null,
                          image,
                        });
                        setAnswer(r.text);
                        setDocument(null);
                        setPassage(null);
                        setImage(null);
                        setMemoryIds([]);
                      })
                    }
                  >
                    {t("Send")}
                  </Button>
                  {answer && (
                    <>
                      <p className="whitespace-pre-wrap text-sm">{answer}</p>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => speak(answer, speechLanguage())}
                      >
                        {t("Read answer aloud")}
                      </Button>
                    </>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("No authorized inference service configured.")}
                </p>
              )}
            </>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
