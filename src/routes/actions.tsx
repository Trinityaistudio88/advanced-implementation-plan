import { useEffect, useState } from "react";
import { LiveWorkspace } from "@/integrations/LiveWorkspace";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Pause, Play, RotateCcw, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { ActionTimeline } from "@/actions/ActionTimeline";
import { AutomationCard } from "@/automations/AutomationCard";
import { AutomationPreview } from "@/automations/AutomationPreview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  DemoTag,
  PageHeader,
  Pill,
  Section,
  StateView,
  Surface,
  TabStrip,
} from "@/design-system/ui";
import { ACTION_STATE_LABEL, actionTone, type TrinityAction } from "@/domain/actions";
import type { AutomationDraft } from "@/domain/automation-parser";
import { activeScope, inScope } from "@/domain/context";
import { ESSENTIAL_ROUTINE_LIMIT, hasFeature } from "@/domain/entitlements";
import type { ExecutionStatus, WorkflowExecution } from "@/domain/types";
import { formatDate, useI18n } from "@/i18n";
import { Gate, UpgradeHint } from "@/licensing/Gate";
import { ConfirmationCard } from "@/privacy/ConfirmationCard";
import { services } from "@/services";
import { AUTOMATION_TEMPLATES } from "@/store/seed";
import { useApp, useLive } from "@/store/store";
import { workspaceView, type WorkspaceView } from "@/domain/customer-workspace";

const TABS = [
  "approvals",
  "timeline",
  "active",
  "scheduled",
  "completed",
  "failed",
  "paused",
  "routines",
  "templates",
  "builder",
  "history",
] as const;
type Tab = (typeof TABS)[number];
import artwork from "@/assets/art/actions.webp.asset.json";

export const Route = createFileRoute("/actions")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: Tab; prompt?: string; view?: WorkspaceView } => {
    const tab = search["tab"];
    const prompt = search["prompt"];
    const view = workspaceView(search["view"]);
    return {
      ...(view ? { view } : {}),
      ...(TABS.includes(tab as Tab) ? { tab: tab as Tab } : {}),
      ...(typeof prompt === "string" && prompt.trim() ? { prompt: prompt.slice(0, 500) } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Actions — TRINITY ONE" },
      {
        name: "description",
        content:
          "Approve, pause and review everything your assistant does, and build automations in plain language with a clear preview of every step.",
      },
      { property: "og:title", content: "Actions — TRINITY ONE" },
      {
        property: "og:description",
        content: "Approvals, tasks and plain-language automations under your control.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Actions,
});

const STATUS_TONE: Record<
  ExecutionStatus,
  "primary" | "success" | "neutral" | "danger" | "warning"
> = {
  active: "primary",
  completed: "success",
  scheduled: "neutral",
  failed: "danger",
  paused: "warning",
};
const STATUS_LABEL: Record<ExecutionStatus, string> = {
  active: "Active",
  completed: "Completed",
  scheduled: "Scheduled",
  failed: "Failed",
  paused: "Paused",
};

function ExecutionRow({
  execution,
  showStatus,
}: {
  execution: WorkflowExecution;
  showStatus?: boolean;
}) {
  const { t, tx, lang } = useI18n();
  const guard = (result: { ok: boolean }) => {
    if (!result.ok)
      toast.error(t("Emergency pause is on"), { description: t("Resume the assistant first.") });
  };
  return (
    <li className="surface grid gap-3 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold">{tx(execution.title)}</p>
          {showStatus ? (
            <Pill tone={STATUS_TONE[execution.status]}>{t(STATUS_LABEL[execution.status])}</Pill>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{tx(execution.detail)}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {formatDate(execution.at, lang, {
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}
        </p>
      </div>
      <div className="flex gap-2">
        {execution.status === "active" ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => guard(services.automation.setExecutionStatus(execution.id, "paused"))}
          >
            <Pause aria-hidden />
            {t("Pause")}
          </Button>
        ) : null}
        {execution.status === "paused" ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => guard(services.automation.setExecutionStatus(execution.id, "active"))}
          >
            <Play aria-hidden />
            {t("Resume")}
          </Button>
        ) : null}
        {execution.status === "failed" ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => guard(services.automation.retryExecution(execution.id))}
          >
            <RotateCcw aria-hidden />
            {t("Retry")}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** One action on the shared lifecycle: intent, current step, evidence or error, and what can be done next. */
function ActionCard({ action }: { action: TrinityAction }) {
  const { t, tx } = useI18n();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true);
    const result = await fn();
    setBusy(false);
    if (!result.ok && result.error === "paused")
      toast.error(t("Emergency pause is on"), { description: t("Resume the assistant first.") });
    if (!result.ok && result.error === "retry_limit")
      toast.error(t("Retry limit reached"), { description: t("Change it under System health.") });
  };
  return (
    <li className="surface grid gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">{t(action.title)}</h3>
          <Pill tone={actionTone(action.status)}>{t(ACTION_STATE_LABEL[action.status])}</Pill>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{t(action.intent)}</p>
        <p className="mt-2 text-xs text-muted-foreground">
          {t(action.capability)} · {action.id}
        </p>
        {action.evidence ? (
          <p className="mt-3 rounded-xl border border-success/40 bg-success/8 p-3 text-sm">
            {tx(action.evidence)}{" "}
            <span className="text-muted-foreground">
              {t("Demonstration: inside this app only.")}
            </span>
          </p>
        ) : null}
        {action.error && action.status === "failed" ? (
          <p className="mt-3 rounded-xl border border-destructive/40 bg-destructive/8 p-3 text-sm">
            {tx(action.error)}
          </p>
        ) : null}
        {action.recovery && action.status !== "completed_verified" ? (
          <p className="mt-2 text-xs text-muted-foreground">{tx(action.recovery)}</p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {action.status === "awaiting_approval" ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void run(() => services.execution.approve(action.id))}
            >
              {t("Approve")}
            </Button>
          ) : null}
          {action.status === "failed" || action.status === "paused" ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void run(() => services.execution.retry(action.id))}
            >
              <RotateCcw aria-hidden />
              {action.status === "paused" ? t("Resume") : t("Retry")}
            </Button>
          ) : null}
          {action.status === "awaiting_approval" ||
          action.status === "failed" ||
          action.status === "paused" ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => services.execution.cancel(action.id)}
            >
              {t("Cancel")}
            </Button>
          ) : null}
        </div>
      </div>
      <ActionTimeline action={action} compact />
    </li>
  );
}

const EMPTY: Record<ExecutionStatus, [string, string]> = {
  active: ["Nothing is running", "Tasks in progress appear here and can be paused at any time."],
  scheduled: ["Nothing is scheduled", "Enabled routines show their next run here."],
  completed: ["Nothing completed yet", "Finished tasks appear here with a short receipt."],
  failed: ["No failed tasks", "If something fails, you will see why and can retry it."],
  paused: ["Nothing is paused", "Paused tasks wait here until you resume them."],
};

function Builder({ initialPrompt, onSaved }: { initialPrompt: string; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const scope = useApp((s) => activeScope(s.context));
  const [prompt, setPrompt] = useState(initialPrompt);
  const [draft, setDraft] = useState<AutomationDraft | null>(
    initialPrompt ? services.automation.preview(initialPrompt, lang) : null,
  );
  useEffect(() => {
    if (initialPrompt) {
      setPrompt(initialPrompt);
      setDraft(services.automation.preview(initialPrompt, lang));
    }
  }, [initialPrompt, lang]);

  const save = () => {
    if (!draft) return;
    const result = services.automation.save(draft, scope);
    if (result.ok) {
      toast.success(t("Automation saved"), {
        description: t("It is disabled until you turn it on."),
      });
      setDraft(null);
      setPrompt("");
      onSaved();
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form
        className="grid content-start gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (prompt.trim()) setDraft(services.automation.preview(prompt.trim(), lang));
        }}
      >
        <Label htmlFor="builder-prompt" className="text-base font-semibold">
          {t("Describe what should happen")}
        </Label>
        <Textarea
          id="builder-prompt"
          rows={5}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t(
            "Every weekday at 7 AM, review my calendar, summarize my important emails and prepare my top three priorities.",
          )}
          className="text-base"
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t(
            "The preview is produced by reading your sentence for schedule, steps and services — not by an AI model. Review and adjust it before saving.",
          )}
        </p>
        <div>
          <Button type="submit" disabled={!prompt.trim()}>
            <Wand2 aria-hidden />
            {t("Build preview")}
          </Button>
        </div>
      </form>
      <div>
        {draft ? (
          <Surface>
            <div className="grid gap-2 pb-2">
              <Label htmlFor="builder-name">{t("Name")}</Label>
              <Input
                id="builder-name"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <AutomationPreview draft={draft} />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button onClick={save} disabled={!draft.name.trim()}>
                {t("Save automation")}
              </Button>
              <span className="text-xs text-muted-foreground">
                {t("Saved automations start disabled.")}
              </span>
            </div>
          </Surface>
        ) : (
          <StateView
            kind="empty"
            title={t("Your preview appears here")}
            description={t(
              "Trigger, conditions, integrations, steps, outputs, schedule, permissions, usage, approvals and error handling — before anything is saved.",
            )}
          />
        )}
      </div>
    </div>
  );
}

function Actions() {
  const { t, tx } = useI18n();
  const {
    tab = "approvals",
    prompt = "",
    view = tab === "builder" || tab === "routines" || tab === "templates"
      ? "automations"
      : "overview",
  } = Route.useSearch();
  const live = useLive();
  const navigate = Route.useNavigate();
  const select = (next: WorkspaceView) => void navigate({ to: ".", search: { view: next } });
  const go = (id: Tab, p?: string) =>
    void navigate({ to: ".", search: { tab: id, ...(p ? { prompt: p } : {}) } });
  const scope = useApp((s) => activeScope(s.context));
  const tier = useApp((s) => s.license.tier);
  const executions = inScope(
    useApp((s) => s.executions),
    scope,
  ).sort((a, c) => c.at.localeCompare(a.at));
  const approvals = inScope(
    useApp((s) => s.approvals),
    scope,
  );
  const automations = inScope(
    useApp((s) => s.automations),
    scope,
  );
  const timeline = inScope(
    useApp((s) => s.actions),
    scope,
  );
  const pending = approvals.filter((a) => a.status === "pending");
  const decided = approvals.filter((a) => a.status !== "pending");
  const count = (s: ExecutionStatus) => executions.filter((e) => e.status === s).length;
  const statusTab = (["active", "scheduled", "completed", "failed", "paused"] as const).find(
    (s) => s === tab,
  );

  return (
    <>
      <PageHeader
        art={artwork.url}
        eyebrow={t("Actions")}
        title={t("Everything in motion")}
        demo={!live}
        description={
          live
            ? t("Manage your authorized actions and connected intelligence.")
            : t(
                "Nothing here contacts a real service. Runs are samples or simulations, and every sensitive action waits for you.",
              )
        }
        actions={
          <>
            <Button asChild variant="outline">
              <Link to="/skills">{t("Open the Skills page")}</Link>
            </Button>
            <Button onClick={() => (live ? select("automations") : go("builder"))}>
              <Wand2 aria-hidden />
              {t("New automation")}
            </Button>
          </>
        }
      />
      <LiveWorkspace view={view} onSelect={select} />
      {!live && (
        <>
          <TabStrip
            label={t("Action sections")}
            value={tab}
            onChange={(id) => go(id)}
            tabs={[
              { id: "approvals", label: t("Pending approvals"), count: pending.length },
              {
                id: "timeline",
                label: t("Timeline"),
                count: timeline.filter(
                  (a) => a.status === "awaiting_approval" || a.status === "failed",
                ).length,
              },
              { id: "active", label: t("Active"), count: count("active") },
              { id: "scheduled", label: t("Scheduled") },
              { id: "completed", label: t("Completed") },
              { id: "failed", label: t("Failed"), count: count("failed") },
              { id: "paused", label: t("Paused") },
              { id: "routines", label: t("Routines") },
              { id: "templates", label: t("Templates") },
              { id: "builder", label: t("Builder") },
              { id: "history", label: t("History") },
            ]}
          />

          {tab === "approvals" ? (
            <>
              {pending.length === 0 ? (
                <StateView
                  kind="empty"
                  title={t("Nothing is waiting for you")}
                  description={t(
                    "When an action needs your decision, it appears here with its destination, what is shared and whether it can be undone.",
                  )}
                />
              ) : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {pending.map((a) => (
                    <ConfirmationCard key={a.id} approval={a} />
                  ))}
                </div>
              )}
              {decided.length > 0 ? (
                <Section title={t("Decided")} className="mt-10">
                  <div className="grid gap-3 lg:grid-cols-2">
                    {decided.map((a) => (
                      <ConfirmationCard key={a.id} approval={a} />
                    ))}
                  </div>
                </Section>
              ) : null}
            </>
          ) : null}

          {tab === "timeline" ? (
            timeline.length === 0 ? (
              <StateView
                kind="empty"
                title={t("Nothing has run yet")}
                description={t(
                  "Run a command and every step appears here: what Trinity intends, what needs you, what finished and what failed.",
                )}
                action={
                  <Button asChild variant="secondary">
                    <Link to="/commands">{t("Open commands")}</Link>
                  </Button>
                }
              />
            ) : (
              <ul className="grid gap-3">
                {timeline.map((a) => (
                  <ActionCard key={a.id} action={a} />
                ))}
              </ul>
            )
          ) : null}

          {statusTab ? (
            count(statusTab) === 0 ? (
              <StateView
                kind="empty"
                title={t(EMPTY[statusTab][0])}
                description={t(EMPTY[statusTab][1])}
              />
            ) : (
              <ul className="grid gap-3">
                {executions
                  .filter((e) => e.status === statusTab)
                  .map((e) => (
                    <ExecutionRow key={e.id} execution={e} />
                  ))}
              </ul>
            )
          ) : null}

          {tab === "routines" ? (
            <>
              {!hasFeature(tier, "routines.advanced") ? (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
                  <span>
                    {t("ESSENTIAL keeps up to {n} routines enabled at once.", {
                      n: ESSENTIAL_ROUTINE_LIMIT,
                    })}
                  </span>
                  <UpgradeHint feature="routines.advanced" compact />
                </div>
              ) : null}
              {automations.length === 0 ? (
                <StateView
                  kind="empty"
                  title={t("No routines in this context")}
                  description={t("Start from a template or describe one in your own words.")}
                  action={<Button onClick={() => go("templates")}>{t("Browse templates")}</Button>}
                />
              ) : (
                <div className="grid gap-3">
                  {automations.map((a) => (
                    <AutomationCard key={a.id} automation={a} />
                  ))}
                </div>
              )}
            </>
          ) : null}

          {tab === "templates" ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {AUTOMATION_TEMPLATES.map((tpl) => (
                <li key={tpl.id} className="surface flex flex-col p-5">
                  <h3 className="text-base font-semibold">{tx(tpl.name)}</h3>
                  <p className="mt-2 flex-1 text-sm italic leading-relaxed text-muted-foreground">
                    “{tx(tpl.prompt)}”
                  </p>
                  <div className="mt-4">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => go("builder", tx(tpl.prompt))}
                    >
                      {t("Use template")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          {tab === "builder" ? (
            <Gate feature="automation.builder">
              <Builder initialPrompt={prompt} onSaved={() => go("routines")} />
            </Gate>
          ) : null}

          {tab === "history" ? (
            <Section title={t("Automation history")} action={<DemoTag>{t("Sample data")}</DemoTag>}>
              {executions.length === 0 ? (
                <StateView kind="empty" title={t("No history yet")} />
              ) : (
                <ul className="grid gap-3">
                  {executions.map((e) => (
                    <ExecutionRow key={e.id} execution={e} showStatus />
                  ))}
                </ul>
              )}
            </Section>
          ) : null}
        </>
      )}
    </>
  );
}
