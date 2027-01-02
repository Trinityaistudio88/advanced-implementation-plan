import { useEffect, useMemo, useRef, useState } from "react";
import { foregroundRefresh } from "@/integrations/foreground-refresh";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  History,
  Lightbulb,
  MessageSquare,
  MessageSquarePlus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Composer } from "@/assistant/Composer";
import { ConversationView } from "@/assistant/Conversation";
import { useAssistant } from "@/assistant/useAssistant";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { KnowledgeResult } from "@/domain/knowledge-search";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { DemoTag, Pill, StateView, StatusDot } from "@/design-system/ui";
import { activeScope, inScope } from "@/domain/context";
import { commandById, type SmartCommand } from "@/domain/commands";
import { hasFeature } from "@/domain/entitlements";
import { ForYou } from "@/personalization/ForYou";
import { Plays } from "@/personalization/Plays";
import { SetupReminder } from "@/personalization/SetupReminder";
import { OrbStage, Readout } from "@/pulse/OrbStage";
import { deliverInsights } from "@/domain/insights";
import { personalize } from "@/domain/personalization";
import { formatRelative, useI18n } from "@/i18n";
import { STATE_LABEL } from "@/integrations/ProviderCards";
import { NextSteps } from "@/personalization/NextSteps";
import { PULSE_LABELS } from "@/pulse/states";
import { TrinityPulse } from "@/pulse/TrinityPulse";
import { services } from "@/services";
import { openCommand, setDemoPanel } from "@/shell/ui-store";
import { useApp, useLive } from "@/store/store";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { ask?: string } => {
    const ask = search["ask"];
    return typeof ask === "string" && ask.trim() ? { ask: ask.slice(0, 300) } : {};
  },
  head: () => ({
    meta: [
      { title: "TRINITY ONE — One intelligence. Your entire life." },
      {
        name: "description",
        content:
          "Your intelligence command center: talk to your assistant, see what needs attention and act with one tap.",
      },
      { property: "og:title", content: "TRINITY ONE — One intelligence. Your entire life." },
      {
        property: "og:description",
        content:
          "A personal AI operating system that learns, anticipates and acts with your authorization.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Home,
});

function useGreeting(): string {
  const { t } = useI18n();
  const name = useApp((s) => s.customer.name.trim());
  const [hour, setHour] = useState(9);
  useEffect(() => setHour(new Date().getHours()), []);
  const base = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return name ? t(`${base}, {name}.`, { name }) : t(`${base}.`);
}

function Home() {
  const live = useLive();
  const { t, tx, lang } = useI18n();
  const { ask } = Route.useSearch();
  const navigate = Route.useNavigate();
  const greeting = useGreeting();
  const { send, stop, busy, streaming } = useAssistant();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [syncError, setSyncError] = useState(false);
  useEffect(() => {
    if (!live || busy) return;
    let active = true;
    const stop = foregroundRefresh(async () => {
      try {
        await services.assistant.refreshHistory?.();
        if (active) setSyncError(false);
      } catch {
        if (active) setSyncError(true);
      }
    });
    return () => {
      active = false;
      stop();
    };
  }, [live, busy]);

  const assistant = useApp((s) => s.assistant);
  const pulse = useApp((s) => s.pulse);
  const context = useApp((s) => s.context);
  const businesses = useApp((s) => s.businesses);
  const tier = useApp((s) => s.license.tier);
  const objectives = useApp((s) => s.preferences.objectives);
  const providers = useApp((s) => s.providers);
  const primaryId = useApp((s) => s.providerConfig.primary);
  const conversations = useApp((s) => s.conversations);
  const activeId = useApp((s) => s.activeConversationId);
  const insights = useApp((s) => s.insights);
  const approvals = useApp((s) => s.approvals);
  const paused = useApp((s) => s.paused);

  const scope = activeScope(context);
  const active = conversations.find((c) => c.id === activeId);
  const inChat = Boolean(active && (active.messages.length > 0 || busy));
  const primary = providers.find((p) => p.id === primaryId);
  const business =
    context.mode === "business" ? businesses.find((b) => b.id === context.businessId) : null;
  const pending = inScope(approvals, scope).filter((a) => a.status === "pending").length;
  const notifications = useApp((s) => s.preferences.notifications);
  const [clock, setClock] = useState<number | null>(null);
  useEffect(() => setClock(Date.now()), []);
  // Home follows the same quiet hours, limits and switches as Today.
  const topInsights =
    hasFeature(tier, "insights.proactive") && clock !== null
      ? deliverInsights(inScope(insights, scope), notifications, new Date(clock))
          .filter((d) => d.delivery === "show" && d.insight.status === "new")
          .map((d) => d.insight)
          .slice(0, 2)
      : [];
  const history = inScope(conversations, scope).filter((c) => c.messages.length > 0);

  // What appears first follows the objectives the customer chose, through the one personalization model.
  const suggestions = useMemo(
    () =>
      personalize(objectives, tier, (id) => commandById(id)?.feature)
        .commands.map((id) => commandById(id))
        .filter((c): c is SmartCommand => c !== undefined)
        .slice(0, 5),
    [objectives, tier],
  );

  // A first request chosen during onboarding arrives in the URL once.
  const asked = useRef(false);
  useEffect(() => {
    if (!ask || asked.current) return;
    asked.current = true;
    void navigate({ to: ".", search: {}, replace: true });
    void send(ask);
  }, [ask, navigate, send]);

  const statusLine = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Pill tone={pulse === "idle" ? "neutral" : "primary"}>
        <StatusDot level={paused ? "off" : "live"} />
        <span role="status" aria-live="polite">
          {paused ? t("Paused") : t(PULSE_LABELS[pulse])}
        </span>
      </Pill>
      {live ? (
        <Link to="/actions" search={{ view: "apps" }} className="rounded-full">
          <Pill>{t("Apps and providers")}</Pill>
        </Link>
      ) : (
        <Link to="/connections" className="rounded-full">
          <Pill tone={primary?.state === "connected" ? "success" : "neutral"}>
            <StatusDot level={primary?.state === "connected" ? "ok" : "off"} />
            {primary
              ? `${primary.name} · ${t(STATE_LABEL[primary.state])}`
              : t("No AI provider connected")}
          </Pill>
        </Link>
      )}
      <Pill>{business ? business.name : t("Personal")}</Pill>
    </div>
  );

  if (inChat && active) {
    return (
      <div className="flex min-h-[calc(100dvh-13rem)] flex-col lg:min-h-[calc(100dvh-8rem)]">
        <div className="mb-6 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("Back to overview")}
            onClick={() => services.assistant.openConversation(null)}
          >
            <ArrowLeft aria-hidden />
          </Button>
          <div className="flex min-w-0 items-center gap-3">
            <TrinityPulse className="w-14 shrink-0" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold">{assistant.name}</h1>
              <p className="truncate text-xs text-muted-foreground">
                {paused ? t("Paused") : t(PULSE_LABELS[pulse])} ·{" "}
                {business ? business.name : t("Personal")}
              </p>
            </div>
          </div>
          <div className="flex">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Conversation history")}
              onClick={() => setHistoryOpen(true)}
            >
              <History aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("New conversation")}
              onClick={() => services.assistant.startConversation()}
              disabled={busy}
            >
              <MessageSquarePlus aria-hidden />
            </Button>
          </div>
        </div>
        <div className="flex-1">
          <ConversationView
            conversation={active}
            streaming={streaming}
            onAsk={(text) => void send(text)}
          />
        </div>
        <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] z-20 mt-8 lg:bottom-4">
          <Composer busy={busy} onSend={(text, files) => void send(text, files)} onStop={stop} />
          {live ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {syncError
                ? t(
                    "Conversation sync unavailable. Your latest server history could not be verified.",
                  )
                : t("Text chat is saved to your account. Delete it from conversation history.")}
            </p>
          ) : null}
        </div>
        <HistorySheet open={historyOpen} onOpenChange={setHistoryOpen} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl xl:max-w-none">
      <section className="flex flex-col items-center text-center">
        {!live && (
          <div className="mb-1">
            <button
              type="button"
              onClick={() => setDemoPanel(true)}
              className="cursor-pointer rounded-full"
            >
              <DemoTag>{t("Demonstration environment")}</DemoTag>
            </button>
          </div>
        )}
        <OrbStage
          {...(live
            ? {}
            : {
                left: <Readout label={t("Waiting for you")} value={pending} />,
                right: <Readout label={t("Suggestions")} value={topInsights.length} />,
              })}
        >
          <TrinityPulse className="-my-3 w-76 max-w-[80vw] sm:-my-6 sm:w-[26rem]" />
        </OrbStage>
        <h1 className="font-display relative -mt-5 text-[2.375rem] text-balance sm:-mt-8 sm:text-6xl">
          {greeting}
        </h1>
        <p className="font-editorial mt-3 text-2xl text-foreground/85 sm:text-3xl">
          {live
            ? t("Open your workspace to review live status.")
            : pending > 0
              ? t("{n} decisions are waiting for you.", { n: pending })
              : t("Everything is in order.")}
        </p>
        <div className="mt-5">{statusLine}</div>
      </section>

      <div className="mx-auto mt-8 max-w-2xl">
        <Composer busy={busy} onSend={(text, files) => void send(text, files)} onStop={stop} />
        {live ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {syncError
              ? t(
                  "Conversation sync unavailable. Your latest server history could not be verified.",
                )
              : t("Text chat is saved to your account. Delete it from conversation history.")}
          </p>
        ) : null}
      </div>

      <SetupReminder />
      <ForYou busy={busy} onAsk={(text) => void send(text)} />
      <Plays busy={busy} onAsk={(text) => void send(text)} />

      {live ? (
        <section
          className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3"
          aria-label={t("Workspace sections")}
        >
          {(
            [
              ["overview", "Command Center"],
              ["tasks", "Tasks and approvals"],
              ["apps", "Apps and providers"],
              ["automations", "Automations"],
              ["library", "Memory and artifacts"],
              ["control", "Safety and budget"],
            ] as const
          ).map(([view, label]) => (
            <Link
              key={view}
              to="/actions"
              search={{ view }}
              className="surface flex min-h-16 items-center justify-between gap-2 p-4 text-sm font-medium hover:border-primary/50"
            >
              {t(label)} <ArrowRight className="size-4 shrink-0 text-primary-text" aria-hidden />
            </Link>
          ))}
        </section>
      ) : (
        <>
          <section
            aria-label={t("Suggested actions")}
            className="no-scrollbar -mx-5 mt-5 flex gap-2 overflow-x-auto px-5 py-1 sm:mx-auto sm:max-w-2xl sm:flex-wrap sm:justify-center sm:px-0"
          >
            {suggestions.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => openCommand(c.id)}
                disabled={busy}
                className="min-h-11 shrink-0 cursor-pointer rounded-full border border-border bg-foreground/3 px-4 text-sm text-foreground/80 transition-colors hover:border-primary/50 hover:bg-primary/8 hover:text-foreground disabled:opacity-50"
              >
                {t(c.label)}
              </button>
            ))}
            <Link
              to="/commands"
              className="inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-medium text-primary-text"
            >
              {t("All commands")}
            </Link>
          </section>

          <div className="mt-14 grid items-start gap-x-6 gap-y-12 lg:grid-cols-2">
            <section className="grid gap-3">
              <div className="flex min-h-7 items-center justify-between">
                <h2 className="text-lg font-semibold tracking-tight">
                  {t("Needs your attention")}
                </h2>
                <DemoTag>{t("Sample data")}</DemoTag>
              </div>
              {pending > 0 ? (
                <Link
                  to="/actions"
                  search={{ tab: "approvals" }}
                  className="surface surface-lit grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 p-5"
                >
                  <span className="medallion size-11">
                    <ShieldCheck className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      {t("{n} actions are waiting for your approval", { n: pending })}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t("Nothing runs until you decide.")}
                    </p>
                  </div>
                  <ArrowRight className="size-4 text-primary-text" aria-hidden />
                </Link>
              ) : null}
              {topInsights.map((i) => (
                <Link
                  key={i.id}
                  to="/today"
                  className="surface grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 p-5"
                >
                  <span className="medallion size-11">
                    <Lightbulb className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{tx(i.noticed)}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{tx(i.action)}</p>
                  </div>
                  <ArrowRight className="size-4 text-primary-text" aria-hidden />
                </Link>
              ))}
              {pending === 0 && topInsights.length === 0 ? (
                <StateView
                  kind="empty"
                  title={t("Nothing needs your attention")}
                  description={t(
                    "New suggestions and approvals for this context will appear here.",
                  )}
                />
              ) : null}
            </section>

            <section className="grid gap-3">
              <div className="flex min-h-7 items-center justify-between">
                <h2 className="text-lg font-semibold tracking-tight">
                  {t("Make Trinity more useful")}
                </h2>
                <Link
                  to="/journey"
                  className="inline-flex min-h-6 items-center text-sm text-primary-text"
                >
                  {t("Your journey")}
                </Link>
              </div>
              <NextSteps limit={2} />
            </section>
          </div>
        </>
      )}
      <section className="mt-12">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">{t("Recent conversations")}</h2>
          {history.length > 3 ? (
            <Button variant="ghost" size="sm" onClick={() => setHistoryOpen(true)}>
              {t("View all")}
            </Button>
          ) : null}
        </div>
        {history.length === 0 ? (
          <StateView
            kind="empty"
            title={t("No conversations yet")}
            description={t("Ask {name} something above to begin.", { name: assistant.name })}
          />
        ) : (
          <ul className="surface grid gap-1 p-2">
            {history.slice(0, 3).map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => services.assistant.openConversation(c.id)}
                  className="grid min-h-14 w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl px-4 text-left transition-colors hover:bg-secondary"
                >
                  <MessageSquare className="size-4 text-primary-text" aria-hidden />
                  <span className="truncate text-sm">{c.title || t("Conversation")}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatRelative(c.updatedAt, lang)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <HistorySheet open={historyOpen} onOpenChange={setHistoryOpen} />
    </div>
  );
}

function HistorySheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, lang } = useI18n();
  const live = useLive();
  const conversations = useApp((s) => s.conversations);
  const scope = useApp((s) => activeScope(s.context));
  const history = inScope(conversations, scope).filter((c) => c.messages.length > 0);
  const [query, setQuery] = useState("");
  const [shared, setShared] = useState(false);
  const [results, setResults] = useState<KnowledgeResult[] | null>(null);
  const [searchError, setSearchError] = useState(false);
  const [searchBusy, setSearchBusy] = useState(false);
  const searchEpoch = useRef(0);
  useEffect(() => {
    searchEpoch.current++;
    setSearchBusy(false);
    setResults(null);
    setQuery("");
    setShared(false);
    setSearchError(false);
    if (live && open) void services.assistant.refreshHistory?.().catch(() => setSearchError(true));
  }, [open, live, scope]);
  async function runSearch() {
    if (!services.assistant.searchWorkspace || query.trim().length < 2) return;
    const epoch = ++searchEpoch.current;
    setSearchBusy(true);
    setSearchError(false);
    try {
      const found = await services.assistant.searchWorkspace(query, shared ? "workspace" : scope);
      if (epoch === searchEpoch.current) setResults(found);
    } catch {
      if (epoch === searchEpoch.current) {
        setSearchError(true);
        setResults(null);
      }
    } finally {
      if (epoch === searchEpoch.current) setSearchBusy(false);
    }
  }
  const kinds: Record<string, string> = {
    conversation: t("Conversation"),
    task: t("Tasks"),
    notification: t("Notifications"),
    memory: t("Memory"),
    artifact: t("Artifacts"),
    skill: t("Skills"),
    workflow: t("Workflows"),
    plugin: t("Plugins"),
    objective: t("Objectives"),
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader className="text-left">
          <SheetTitle className="font-display text-2xl">{t("Conversation history")}</SheetTitle>
          <SheetDescription>
            {live
              ? t(
                  "Your text conversations sync across signed-in devices. Safety commands and attachments are not saved.",
                )
              : t("Conversations from the current context, stored only in this browser.")}
          </SheetDescription>
        </SheetHeader>
        {live ? (
          <form
            className="mt-5 grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch();
            }}
          >
            <label className="text-sm font-medium" htmlFor="workspace-search">
              {t("Search your workspace")}
            </label>
            <p className="text-xs text-muted-foreground">
              {t("Search related English and Spanish terms, even when the wording is different.")}
            </p>
            <Input
              id="workspace-search"
              value={query}
              onChange={(e) => {
                searchEpoch.current++;
                setSearchBusy(false);
                setQuery(e.target.value);
                setResults(null);
              }}
              maxLength={100}
              placeholder={t("Search history and records")}
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={shared}
                onChange={(e) => {
                  searchEpoch.current++;
                  setSearchBusy(false);
                  setShared(e.target.checked);
                  setResults(null);
                }}
              />
              {t("Search shared workspace tools instead")}
            </label>
            <Button type="submit" disabled={searchBusy || query.trim().length < 2}>
              {t("Search")}
            </Button>
            {searchError ? (
              <p role="alert" className="text-sm text-muted-foreground">
                {t("Server history or search could not be loaded.")}
              </p>
            ) : null}
          </form>
        ) : null}
        <div className="mt-6">
          {results !== null ? (
            results.length ? (
              <ul className="grid gap-2">
                {results.map((r) => (
                  <li key={r.kind + r.id} className="rounded-xl border border-border p-3">
                    <span className="block text-xs text-muted-foreground">
                      {kinds[r.kind] ?? r.kind}{" "}
                      {r.match === "related"
                        ? " · " + t("Related concept")
                        : r.match === "content"
                          ? " · " + t("Matched content")
                          : ""}
                    </span>
                    {r.kind === "conversation" ? (
                      <button
                        type="button"
                        className="text-left text-sm font-medium"
                        onClick={() => {
                          services.assistant.openConversation(r.id);
                          onOpenChange(false);
                        }}
                      >
                        {r.title}
                      </button>
                    ) : (
                      <span className="text-sm font-medium">{r.title}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <StateView kind="empty" title={t("No results found")} />
            )
          ) : history.length === 0 ? (
            <StateView kind="empty" title={t("No conversations yet")} />
          ) : (
            <ul className="grid gap-1">
              {history.map((c) => (
                <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      services.assistant.openConversation(c.id);
                      onOpenChange(false);
                    }}
                    className="min-h-14 cursor-pointer rounded-2xl px-3 py-2 text-left transition-colors hover:bg-secondary"
                  >
                    <span className="block truncate text-sm">{c.title || t("Conversation")}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatRelative(c.updatedAt, lang)}
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("Delete conversation")}
                    onClick={() => services.assistant.deleteConversation(c.id)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
