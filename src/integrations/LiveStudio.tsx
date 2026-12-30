import { importN8n, type ImportReport } from "@/domain/workflow/n8n";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatInputs, parseInputs } from "@/domain/workflow/inputs";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import {
  addNode,
  connect,
  diff,
  disconnect,
  emptyDefinition,
  insert,
  NODE_LABELS,
  removeNode,
  updateNode,
} from "@/domain/workflow/edit";
import {
  NODE_TYPES,
  OPERATORS,
  validate,
  type Branch,
  type Definition,
  type NodeType,
  type States,
  type Trigger,
  type WorkflowNode,
} from "@/domain/workflow/graph";
import { classifyFailure, FAILURE_ADVICE } from "@/domain/workflow/failure";
import { callApi } from "./api";
import { LiveDecision } from "./LiveDecision";
import { LivePlugins } from "./LivePlugins";
import { LiveSkills, type SkillSummary } from "./LiveSkills";
import { LiveLessons } from "./LiveLessons";
import { LivePlaybooks } from "./LivePlaybooks";
import { LiveComposerTools } from "./LiveComposerTools";
import { DemonstrationFrames } from "./DemonstrationFrames";
import { combineImages } from "./attachments";
import { SKILL_LIMITS, type SkillExample } from "@/domain/workflow/skill";

// The graph library loads only when the canvas is opened.
const StudioCanvas = lazy(() => import("./StudioCanvas"));

interface Review {
  manifest: { tools: string[]; modelSteps: number; approvals: number };
  needs: { ability: string; status: string }[];
  dryRun: { outcome: string };
  inferred?: string[];
  corrected?: boolean;
  examples?: SkillExample[];
  /** What was asked for, kept so the gaps can be checked again after connecting something. */
  objective: string;
}
const CONVERSION: Record<ImportReport["status"], string> = {
  converted: "Converted",
  approximated: "Converted with a difference",
  manual: "You do this by hand",
  replaced: "Replaced",
  disabled: "Skipped",
};

interface Workflow {
  id: string;
  name: string;
  draft: Definition;
  active_version: number | null;
  enabled: boolean;
  next_at: string | null;
  suspended_at?: string | null;
  snoozed_until?: string | null;
}
interface Run {
  id: string;
  workflow_id: string;
  name: string;
  status: string;
  state: States;
  created_at: string;
  pending_approvals?: string[];
  questions?: string[];
}
interface Trace {
  outcome: string;
  trace: { id: string; status: string; output?: unknown }[];
}
interface RunEvidence {
  events: { node_id: string | null; kind: string; created_at: string; detail: unknown }[];
  invocations: {
    node_id: string;
    generation: number;
    attempt: number;
    kind: string;
    status: string;
    reserved_tokens: number;
    actual_tokens: number | null;
  }[];
  approvals: { node_id: string; status: string; expires_at: string }[];
}
interface Snapshot {
  canWrite: boolean;
  stats: { completed: number; failed: number; open: number };
  health?: { workflow_id: string; completed: number; failed: number; seconds: number | null }[];
  templates: {
    id: string;
    name: string;
    description: string;
    category: string;
    definition: Definition;
  }[];
  skills?: SkillSummary[];
  gaps?: { id: string; objective: string; ready: boolean }[];
  workflows: Workflow[];
  runs: Run[];
}
interface Editing {
  id: string | null;
  name: string;
  history: Definition[];
  at: number;
}

const select = "rounded-md border bg-background p-2 text-sm";

export function LiveStudio() {
  const { t } = useI18n();
  const [data, setData] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [fix, setFix] = useState({ workflowId: "", explanation: "", lesson: "" });
  const [selected, setSelected] = useState("");
  const [canvas, setCanvas] = useState(false);
  const [objective, setObjective] = useState("");
  const [demonstration, setDemonstration] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [frames, setFrames] = useState<Blob[]>([]);
  const [capturing, setCapturing] = useState(false);
  const [screensReviewed, setScreensReviewed] = useState(false);
  const [imported, setImported] = useState<ImportReport[]>([]);
  const [attached, setAttached] = useState<{ name: string; text: string } | null>(null);
  const [input, setInput] = useState("{}");
  const [samples, setSamples] = useState("{}");
  const [failures, setFailures] = useState<string[]>([]);
  const [simulation, setSimulation] = useState<Trace | null>(null);
  const [evidence, setEvidence] = useState<{ id: string; detail: RunEvidence } | null>(null);
  const [ideas, setIdeas] = useState<{ objective: string; times: number }[] | null>(null);
  const [hook, setHook] = useState<{ hookPath: string; hookSecret: string } | null>(null);

  const refresh = useCallback(async () => setData(await callApi("studio")), []);
  const run = useCallback(
    async (work: () => Promise<unknown>) => {
      setBusy(true);
      setNotice("");
      try {
        await work();
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "request_failed");
      }
      await refresh().catch(() => setNotice("request_failed"));
      setBusy(false);
    },
    [refresh],
  );
  useEffect(() => void run(async () => {}), [run]);
  const active = data?.runs.some((r) => ["queued", "running", "waiting"].includes(r.status));
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void refresh().catch(() => {}), 4000);
    return () => clearInterval(timer);
  }, [active, refresh]);

  if (!data)
    return (
      <p role="status" className="text-sm">
        {notice || t("Loading automations…")}
      </p>
    );

  const definition = editing?.history[editing.at];
  const change = (next: Definition) => {
    setSimulation(null);
    setEditing((e) =>
      e && next !== e.history[e.at]
        ? {
            ...e,
            history: [...e.history.slice(0, e.at + 1), next].slice(-50),
            at: Math.min(e.at + 1, 49),
          }
        : e,
    );
  };
  const openEditor = (id: string | null, name: string, draft: Definition) => {
    setEditing({ id, name, history: [structuredClone(draft)], at: 0 });
    setSelected(draft.nodes[0]?.id ?? "");
    setHook(null);
    setSamples("{}");
    setFailures([]);
    setSimulation(null);
  };
  const post = (path: string, body: object = {}) => run(() => callApi("studio" + path, body));
  const saveDraft = async () => {
    const body = { name: editing!.name, definition };
    const result = await callApi(
      editing!.id ? `studio/workflows/${editing!.id}` : "studio/workflows",
      body,
    );
    setEditing({ ...editing!, id: result.id });
    return result.id as string;
  };
  const latest = data.runs.find((r) => r.workflow_id === editing?.id);
  const node = definition?.nodes.find((n) => n.id === selected);
  const problems = definition ? validate(definition) : [];
  const live = data.workflows.find((w) => w.id === editing?.id);
  // The saved draft is compared with what is on screen, so the review shows unsaved edits.
  const changes = live && definition ? diff(live.draft, definition) : null;
  const download = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify({ name: editing!.name, definition }, null, 2)], {
        type: "application/json",
      }),
    );
    link.download = "automation.json";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="grid gap-4 border-t pt-4">
      <h3 className="font-semibold">{t("Automation Studio")}</h3>
      <p className="text-sm text-muted-foreground">
        {t("Last 30 days")}: {data.stats.completed} {t("completed")} · {data.stats.failed}{" "}
        {t("failed")} · {data.stats.open} {t("in progress")}
      </p>

      <LiveSkills
        skills={data.skills ?? []}
        runs={data.runs}
        canWrite={data.canWrite}
        busy={busy}
        run={run}
        draft={
          editing && definition
            ? { name: editing.name, definition, selected, valid: problems.length === 0 }
            : null
        }
        onInsert={change}
      />
      <LivePlugins busy={busy} run={run} canWrite={data.canWrite} onChanged={refresh} />

      {data.canWrite ? (
        <div className="grid gap-2">
          <label className="text-sm font-medium" htmlFor="studio-objective">
            {t("What would you like TRINITY to automate?")}
          </label>
          <textarea
            id="studio-objective"
            className="min-h-20 rounded-md border bg-background p-2 text-sm"
            value={objective}
            maxLength={2000}
            onChange={(e) => setObjective(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={demonstration}
              onChange={(e) => {
                setDemonstration(e.target.checked);
                setScreensReviewed(false);
                if (!e.target.checked) {
                  setFrames([]);
                  setCapturing(false);
                }
              }}
            />
            {t("These are steps I did myself")}
          </label>
          {demonstration && (
            <>
              <DemonstrationFrames
                frames={frames}
                onChange={(next) => {
                  setFrames(next);
                  setScreensReviewed(false);
                }}
                busy={busy}
                onRecordingChange={setCapturing}
              />
              {!!frames.length && (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={screensReviewed}
                    disabled={capturing || busy}
                    onChange={(e) => setScreensReviewed(e.target.checked)}
                  />
                  {t(
                    "I reviewed these screenshots and authorize sending them with this draft request to the configured AI model.",
                  )}
                </label>
              )}
            </>
          )}
          <LiveComposerTools
            busy={busy}
            document={attached}
            onDocument={setAttached}
            onTranscript={(said) => setObjective((v) => `${v} ${said}`.trim().slice(0, 2000))}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={
                busy ||
                capturing ||
                !objective.trim() ||
                (demonstration && frames.length > 0 && !screensReviewed)
              }
              onClick={() =>
                void run(async () => {
                  const result = await callApi("studio/generate", {
                    objective: [objective, attached?.text]
                      .filter(Boolean)
                      .join("\n\n")
                      .slice(0, 2000),
                    ...(editing && definition?.nodes.length ? { definition } : {}),
                    demonstration,
                    ...(demonstration && frames.length
                      ? { image: await combineImages(frames) }
                      : {}),
                  });
                  setFrames([]);
                  setScreensReviewed(false);
                  setReview(result.review ? { ...result.review, objective } : null);
                  setImported([]);
                  if (editing) change(result.definition);
                  else openEditor(null, result.name, result.definition);
                  setObjective("");
                })
              }
            >
              {editing ? t("Change with AI") : t("Draft with AI")}
            </Button>
            <Button
              variant="outline"
              onClick={() => openEditor(null, t("New automation"), emptyDefinition())}
            >
              {t("Start empty")}
            </Button>
            <select
              className={select}
              aria-label={t("Templates")}
              value=""
              onChange={(e) => {
                const found = data.templates.find((x) => x.id === e.target.value);
                if (found) openEditor(null, t(found.name), found.definition);
              }}
            >
              <option value="">{t("Templates")}</option>
              {[...new Set(data.templates.map((x) => x.category))].map((category) => (
                <optgroup key={category} label={t(category)}>
                  {data.templates
                    .filter((x) => x.category === category)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {t(x.name)}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </div>
          {review && (
            <ul className="rounded-md border p-2 text-sm" aria-label={t("Draft review")}>
              <li>
                {t("Tools it may use: {tools}", {
                  tools: review.manifest.tools.join(", ") || t("none"),
                })}
              </li>
              <li>{t("AI steps: {n}", { n: review.manifest.modelSteps })}</li>
              <li>{t("Times it asks you: {n}", { n: review.manifest.approvals })}</li>
              <li>
                {review.dryRun.outcome === "completed"
                  ? t("Dry run with sample data passed.")
                  : t("Dry run with sample data failed.")}
              </li>
              {review.inferred && (
                <li>
                  {t("Steps I guessed, not shown by you: {steps}", {
                    steps: review.inferred.join(", ") || t("none"),
                  })}
                </li>
              )}
              {review.needs
                .filter((n) => n.status !== "covered")
                .map((n) => (
                  <li key={n.ability}>
                    {t("Cannot do yet: {ability}", { ability: t(n.ability) })}
                  </li>
                ))}
              {review.needs.some((n) => n.status !== "covered") && (
                <li>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const found = await callApi("capabilities/analyze", {
                          objective: review.objective,
                        });
                        setReview({ ...review, needs: found.needs });
                      })
                    }
                  >
                    {t("I connected it, check again")}
                  </Button>
                </li>
              )}
              {review.corrected && <li>{t("The first draft was invalid and was corrected.")}</li>}
              {definition && editing && (
                <li>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || problems.length > 0}
                    onClick={() =>
                      void run(async () => {
                        await callApi("studio/skills", {
                          name: editing.name.slice(0, SKILL_LIMITS.name),
                          description: "",
                          definition,
                          examples: review.examples ?? [],
                        });
                        setReview(null);
                        setNotice(t("Saved to your skill library."));
                      })
                    }
                  >
                    {t("Save as skill")}
                  </Button>
                  {!!review.examples?.length &&
                    ` ${t("Tested examples")}: ${review.examples.length}`}
                </li>
              )}
              <li>{t("Check it, then publish. Nothing runs before that.")}</li>
            </ul>
          )}
          {imported.length > 0 && (
            <ul className="rounded-md border p-2 text-sm" aria-label={t("Import report")}>
              {imported.map((r, i) => (
                <li key={i}>
                  <strong>{r.name}</strong>: {t(CONVERSION[r.status])}
                  {r.note && <span className="text-muted-foreground"> · {t(r.note)}</span>}
                </li>
              ))}
            </ul>
          )}
          {!!data.gaps?.length && (
            <ul className="grid gap-2 text-sm" aria-label={t("Waiting for a connection")}>
              {data.gaps.map((g) => (
                <li key={g.id} className="grid gap-1 rounded-md border p-2">
                  <span className="line-clamp-2 break-words">{g.objective}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground">
                      {g.ready ? t("Ready to build") : t("Waiting for a connection")}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => setObjective(g.objective)}>
                      {t("Use this request")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void run(() => callApi(`studio/gaps/${g.id}/delete`, {}))}
                    >
                      {t("Forget")}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <LivePlaybooks onDraft={(name, draft) => openEditor(null, name, draft)} />
          <label className="grid gap-1 text-sm">
            {t("Import from a file")}
            <input
              type="file"
              accept="application/json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file || file.size > 100_000) return;
                void file.text().then((text) => {
                  try {
                    const found = JSON.parse(text);
                    const n8n = found.connections ? importN8n(found) : null;
                    if (n8n) {
                      // Opened as a draft with its report; publishing still validates it.
                      setImported(n8n.report);
                      setReview(null);
                      return openEditor(null, n8n.name, n8n.definition);
                    }
                    // Imported files are untrusted: only a fully valid graph is opened.
                    if (validate(found.definition).length) throw new Error();
                    openEditor(null, String(found.name).slice(0, 120), found.definition);
                  } catch {
                    setNotice("invalid_file");
                  }
                });
              }}
            />
          </label>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(async () =>
                setIdeas((await callApi("studio/suggestions")).suggestions ?? []),
              )
            }
          >
            {t("Find things to automate")}
          </Button>
          {ideas?.length === 0 && <p className="text-sm">{t("No repeated requests found yet.")}</p>}
          {ideas?.map((idea) => (
            <Button
              key={idea.objective}
              variant="outline"
              className="h-auto justify-start whitespace-normal text-left"
              onClick={() =>
                openEditor(null, idea.objective.slice(0, 120), {
                  ...emptyDefinition(),
                  nodes: [
                    {
                      id: "team",
                      type: "agent",
                      label: t("Specialist mission"),
                      config: { objective: idea.objective },
                    },
                    {
                      id: "send",
                      type: "notify",
                      label: t("Notify me"),
                      config: { message: "{{steps.team.output}}" },
                    },
                  ],
                  edges: [{ from: "team", to: "send" }],
                })
              }
            >
              {idea.objective} ({idea.times}×)
            </Button>
          ))}
        </div>
      ) : (
        <p className="text-sm">{t("Automations need the Pro plan.")}</p>
      )}

      {notice && (
        <p role="status" className="text-sm text-destructive">
          {notice}
        </p>
      )}

      {editing && definition && (
        <section className="grid gap-3 rounded-lg border p-3" aria-label={t("Editor")}>
          <Input
            aria-label={t("Automation name")}
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
          />
          {editing.id && fix.workflowId === editing.id && fix.explanation && (
            <p role="status" className="text-sm">
              {t("Suggested fix, not saved yet")}: {fix.explanation}
            </p>
          )}
          {editing.id && (
            <LiveLessons
              key={editing.id}
              workflowId={editing.id}
              suggestion={fix.workflowId === editing.id ? fix.lesson : ""}
            />
          )}
          <TriggerFields
            trigger={definition.trigger}
            workflows={data.workflows.filter((w) => w.id !== editing.id && w.enabled)}
            onChange={(trigger) => change({ ...definition, trigger })}
          />
          <select
            className={select}
            aria-label={t("If it fails, run")}
            value={definition.onFailure ?? ""}
            onChange={(e) => {
              const { onFailure: _previous, ...rest } = definition;
              change(e.target.value ? { ...rest, onFailure: e.target.value } : rest);
            }}
          >
            <option value="">{t("If it fails, run")}</option>
            {data.workflows
              .filter((w) => w.id !== editing.id && w.enabled)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
          </select>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {definition.trigger.type === "schedule" && (
              <select
                className={select}
                aria-label={t("If the last run is unfinished")}
                value={definition.trigger.overlap ?? "skip"}
                onChange={(e) =>
                  change({
                    ...definition,
                    trigger: { ...definition.trigger, overlap: e.target.value as "skip" | "queue" },
                  })
                }
              >
                <option value="skip">{t("Skip")}</option>
                <option value="queue">{t("Wait in line")}</option>
              </select>
            )}
            <input
              key={editing.id}
              className={select}
              aria-label={t("Values needed to start")}
              placeholder={t("Values needed, e.g. email, amount:number")}
              defaultValue={formatInputs(definition.inputs)}
              onBlur={(e) => {
                const fields = parseInputs(e.target.value);
                e.target.setCustomValidity(
                  fields ? "" : t("Use names, optionally :number or :boolean"),
                );
                if (!fields) return void e.target.reportValidity();
                const { inputs: _old, ...rest } = definition;
                change(fields.length ? { ...rest, inputs: fields } : rest);
              }}
            />
            <input
              type="number"
              min={1}
              className={select}
              aria-label={t("Token limit per run")}
              placeholder={t("Token limit per run")}
              value={definition.maxTokens ?? ""}
              onChange={(e) => {
                const { maxTokens: _old, ...rest } = definition;
                const value = Math.floor(Number(e.target.value));
                change(value > 0 ? { ...rest, maxTokens: value } : rest);
              }}
            />
            {data.workflows.some((w) => w.id !== editing.id) && (
              <select
                className={select}
                aria-label={t("Reuse a saved automation")}
                value=""
                onChange={(e) => {
                  const found = data.workflows.find((w) => w.id === e.target.value);
                  if (found) change(insert(definition, found.draft, selected || undefined));
                }}
              >
                <option value="">{t("Reuse a saved automation")}</option>
                {data.workflows
                  .filter((w) => w.id !== editing.id)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
              </select>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={!definition.nodes.length}
              onClick={download}
            >
              {t("Export")}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              className={select}
              aria-label={t("Add a step")}
              value=""
              onChange={(e) => {
                const type = e.target.value as NodeType;
                const next = addNode(definition, type, t(NODE_LABELS[type]));
                const added = next.nodes[next.nodes.length - 1]!;
                change(selected ? connect(next, selected, added.id) : next);
                setSelected(added.id);
              }}
            >
              <option value="">{t("Add a step")}</option>
              {NODE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(NODE_LABELS[type])}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="outline"
              disabled={!editing.at}
              onClick={() => setEditing({ ...editing, at: editing.at - 1 })}
            >
              {t("Undo")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={editing.at >= editing.history.length - 1}
              onClick={() => setEditing({ ...editing, at: editing.at + 1 })}
            >
              {t("Redo")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-pressed={canvas}
              onClick={() => setCanvas(!canvas)}
            >
              {canvas ? t("Hide canvas") : t("Show canvas")}
            </Button>
          </div>
          {canvas && (
            <Suspense fallback={<p role="status">{t("Loading canvas…")}</p>}>
              <StudioCanvas
                definition={definition}
                onChange={change}
                onSelect={setSelected}
                states={latest?.state}
              />
            </Suspense>
          )}
          {/* The list is the accessible view of the same graph, and the main one on phones. */}
          <ol className="grid gap-1">
            {definition.nodes.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  aria-current={n.id === selected}
                  className={`w-full rounded-md border p-2 text-left text-sm ${n.id === selected ? "border-primary" : ""}`}
                  onClick={() => setSelected(n.id)}
                >
                  <strong>{n.label}</strong> <span className="text-muted-foreground">({n.id})</span>
                  {definition.edges
                    .filter((e) => e.from === n.id)
                    .map((e) => (
                      <span key={e.to} className="block text-muted-foreground">
                        → {e.to} {e.when ? `(${e.when})` : ""}
                      </span>
                    ))}
                </button>
              </li>
            ))}
          </ol>
          {node && (
            <Inspector
              key={node.id}
              node={node}
              definition={definition}
              workflows={data.workflows.filter((w) => w.id !== editing.id && w.enabled)}
              onChange={change}
              onRemove={() => {
                change(removeNode(definition, node.id));
                setSelected("");
              }}
            />
          )}
          {problems.length > 0 && (
            <p className="text-sm text-destructive">
              {t("Fix before publishing")}: {problems.join(", ")}
            </p>
          )}
          {changes &&
          (changes.added.length ||
            changes.removed.length ||
            changes.changed.length ||
            changes.rewired ||
            changes.trigger) ? (
            <p className="text-sm text-muted-foreground">
              {t("Changes not yet saved")}: +{changes.added.join(", ") || "0"} · −
              {changes.removed.join(", ") || "0"} · ~{changes.changed.join(", ") || "0"}
              {changes.rewired ? ` · ${t("connections")}` : ""}
              {changes.trigger ? ` · ${t("trigger")}` : ""}
            </p>
          ) : null}
          <label className="grid gap-1 text-sm">
            {t("Test input (JSON)")}
            <textarea
              className="rounded-md border bg-background p-2 font-mono text-xs"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setSimulation(null);
              }}
            />
          </label>
          <details className="rounded-md border p-3 text-sm">
            <summary className="cursor-pointer font-medium">{t("Advanced simulation")}</summary>
            <label className="mt-3 grid gap-1">
              {t("Sample step outputs (JSON)")}
              <textarea
                maxLength={16000}
                className="min-h-20 rounded-md border bg-background p-2 font-mono text-xs"
                value={samples}
                onChange={(e) => {
                  setSamples(e.target.value);
                  setSimulation(null);
                }}
              />
            </label>
            <p className="mt-3 mb-2 text-muted-foreground">
              {t("Simulate a failure in selected steps")}
            </p>
            <div className="grid gap-1 sm:grid-cols-2">
              {definition.nodes.map((n) => (
                <label key={n.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={failures.includes(n.id)}
                    onChange={(e) => {
                      setFailures((old) =>
                        e.target.checked ? [...old, n.id] : old.filter((id) => id !== n.id),
                      );
                      setSimulation(null);
                    }}
                  />{" "}
                  {n.label}
                </label>
              ))}
            </div>
          </details>
          {simulation && (
            <section className="grid gap-2 rounded-md border p-3" aria-live="polite">
              <div className="flex items-center justify-between gap-2">
                <strong>{t("Dry run (nothing was executed)")}</strong>
                <span>{simulation.outcome}</span>
              </div>
              {simulation.trace.map((s) => (
                <div key={s.id} className="rounded-md bg-muted/40 p-2 text-xs">
                  <p className="font-medium">
                    {s.id} · {s.status}
                  </p>
                  {s.output !== undefined && (
                    <pre className="whitespace-pre-wrap break-all">
                      {JSON.stringify(s.output, null, 2)}
                    </pre>
                  )}
                </div>
              ))}
            </section>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !data.canWrite || !definition.nodes.length}
              onClick={() => void run(saveDraft)}
            >
              {t("Save draft")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || problems.length > 0}
              onClick={() =>
                void run(async () => {
                  const result = await callApi("studio/simulate", {
                    definition,
                    input: JSON.parse(input),
                    samples: JSON.parse(samples),
                    failures: failures.filter((id) => definition.nodes.some((n) => n.id === id)),
                  });
                  setSimulation(result);
                })
              }
            >
              {t("Dry run")}
            </Button>
            <Button
              size="sm"
              disabled={busy || !data.canWrite || problems.length > 0}
              onClick={() =>
                void run(async () => {
                  const id = await saveDraft();
                  const result = await callApi(`studio/workflows/${id}/publish`, {});
                  setHook(result.hookSecret ? result : null);
                })
              }
            >
              {t("Publish and activate")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
              {t("Close")}
            </Button>
          </div>
          {hook && (
            <p className="break-all text-sm">
              {t("Save this signing secret now; it is not shown again.")}{" "}
              <code>{hook.hookPath}</code> <code>{hook.hookSecret}</code>
            </p>
          )}
        </section>
      )}

      <ul className="grid gap-2">
        {data.workflows.map((w) => (
          <li
            key={w.id}
            className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm"
          >
            <strong className="mr-auto">{w.name}</strong>
            {data.health
              ?.filter((h) => h.workflow_id === w.id)
              .map((h) => (
                <span key={h.workflow_id} className="text-muted-foreground">
                  {t("Last 30 days")}: {h.completed} {t("completed")} · {h.failed} {t("failed")}
                  {h.seconds === null ? "" : ` · ${h.seconds}s`}
                </span>
              ))}
            <span className="text-muted-foreground">
              {w.enabled ? `${t("Active")} v${w.active_version}` : t("Off")}
              {w.next_at ? ` · ${new Date(w.next_at).toLocaleString()}` : ""}
            </span>
            {w.enabled && data.canWrite && (
              <select
                className={select}
                aria-label={`${t("Pause for")}: ${w.name}`}
                value=""
                disabled={busy}
                onChange={(e) => {
                  const days = Number(e.target.value);
                  void post(`/workflows/${w.id}/snooze`, {
                    until: days ? new Date(Date.now() + days * 86_400_000).toISOString() : null,
                  });
                }}
              >
                <option value="">
                  {w.snoozed_until && Date.parse(w.snoozed_until) > Date.now()
                    ? `${t("Paused until")} ${new Date(w.snoozed_until).toLocaleDateString()}`
                    : t("Pause for")}
                </option>
                {[1, 7, 14, 30].map((days) => (
                  <option key={days} value={days}>
                    {days} {t("days")}
                  </option>
                ))}
                <option value="0">{t("Resume now")}</option>
              </select>
            )}
            {w.suspended_at && (
              <>
                <span role="status" className="text-destructive">
                  {t("Automatic triggers paused after repeated failures")}
                </span>
                <Button
                  size="sm"
                  disabled={busy || !data.canWrite}
                  onClick={() => void post(`/workflows/${w.id}/resume-triggers`)}
                >
                  {t("Resume triggers")}
                </Button>
              </>
            )}
            {w.enabled && data.canWrite && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  if (
                    !window.confirm(
                      t(
                        "Let this automation run its steps without asking, up to 30 times in 30 days? High-risk steps will still ask.",
                      ),
                    )
                  )
                    return;
                  void post(`/workflows/${w.id}/authorize`, { uses: 30, days: 30 });
                }}
              >
                {t("Allow unattended")}
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => openEditor(w.id, w.name, w.draft)}>
              {t("Edit")}
            </Button>
            {w.enabled && (
              <>
                <Button
                  size="sm"
                  disabled={busy || !data.canWrite}
                  onClick={() =>
                    void run(() =>
                      callApi(`studio/workflows/${w.id}/run`, {
                        requestId: crypto.randomUUID(),
                        input: JSON.parse(input),
                      }),
                    )
                  }
                >
                  {t("Run now")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void post(`/workflows/${w.id}/disable`)}
                >
                  {t("Turn off")}
                </Button>
              </>
            )}
            {(w.active_version ?? 0) > 1 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void post(`/workflows/${w.id}/rollback`, { version: w.active_version! - 1 })
                }
              >
                {t("Previous version")}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void post(`/workflows/${w.id}/delete`)}
            >
              {t("Delete")}
            </Button>
          </li>
        ))}
      </ul>

      <ul className="grid gap-2" aria-label={t("Recent runs")}>
        {data.runs.map((r) => (
          <li key={r.id} className="grid gap-2 rounded-md border p-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="mr-auto">{r.name}</strong>
              <span>{r.status}</span>
              {["queued", "running", "waiting"].includes(r.status) && (
                <Button size="sm" variant="ghost" onClick={() => void post(`/runs/${r.id}/pause`)}>
                  {t("Pause")}
                </Button>
              )}
              {r.status === "paused" && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!data.canWrite}
                  onClick={() => void post(`/runs/${r.id}/resume`)}
                >
                  {t("Resume")}
                </Button>
              )}
              {r.status === "failed" &&
                data.canWrite &&
                !Object.values(r.state).some(
                  (s) =>
                    s.error === "reconciliation_required" ||
                    s.error === "child_outcome_unresolved" ||
                    (s.status === "failed" && !!s.ref),
                ) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void post(`/runs/${r.id}/retry`)}
                  >
                    {t("Retry failed steps")}
                  </Button>
                )}
              {r.status === "failed" && data.canWrite && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const result = await callApi(`studio/runs/${r.id}/repair`, {});
                      openEditor(r.workflow_id, result.name, result.definition);
                      setFix({
                        workflowId: r.workflow_id,
                        explanation: result.explanation,
                        lesson: result.lesson,
                      });
                    })
                  }
                >
                  {t("Suggest a fix")}
                </Button>
              )}
              {["queued", "running", "waiting", "paused", "failed"].includes(r.status) && (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => void post(`/runs/${r.id}/cancel`)}
                >
                  {t("Cancel")}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    setEvidence({ id: r.id, detail: await callApi(`studio/runs/${r.id}`) }),
                  )
                }
              >
                {t("Run evidence")}
              </Button>
              {Object.values(r.state).some(
                (s) =>
                  s.error === "reconciliation_required" || s.error === "child_outcome_unresolved",
              ) && (
                <span className="text-amber-600 dark:text-amber-400">
                  {t("Reconciliation required — automatic replay blocked")}
                </span>
              )}
            </div>
            {evidence?.id === r.id && (
              <section className="grid gap-2 rounded-md border bg-muted/20 p-2">
                <div className="flex items-center justify-between">
                  <strong>{t("Run evidence")}</strong>
                  <Button size="sm" variant="ghost" onClick={() => setEvidence(null)}>
                    {t("Close")}
                  </Button>
                </div>
                <strong className="text-xs">{t("Invocation ledger")}</strong>
                {evidence.detail.invocations?.map((i, index) => (
                  <p key={index} className="text-xs break-all">
                    {i.node_id} · {i.kind} · {i.status} · {t("Reserved / actual tokens")}:{" "}
                    {i.reserved_tokens} / {i.actual_tokens ?? "—"}
                  </p>
                ))}
                <strong className="text-xs">{t("Approval history")}</strong>
                {evidence.detail.approvals?.map((a, index) => (
                  <p key={index} className="text-xs">
                    {a.node_id} · {a.status} · {new Date(a.expires_at).toLocaleString()}
                  </p>
                ))}
                <strong className="text-xs">{t("Execution timeline")}</strong>
                {evidence.detail.events?.map((e, index) => (
                  <p key={index} className="text-xs">
                    {new Date(e.created_at).toLocaleString()} · {e.node_id ?? "—"} · {e.kind}
                  </p>
                ))}
              </section>
            )}
            {Object.entries(r.state).map(([id, s]) => (
              <div key={id}>
                <span className="text-muted-foreground">
                  {id}: {s.status}
                  {s.error ? ` (${s.error})` : ""}
                </span>
                {s.status === "failed" && s.error && (
                  <p className="text-xs">{t(FAILURE_ADVICE[classifyFailure(s.error)])}</p>
                )}
                {/* Approval steps show exactly the text the decision is bound to. */}
                {s.status === "waiting" &&
                  typeof s.output === "string" &&
                  s.ref &&
                  r.pending_approvals?.includes(id) && (
                    <div className="mt-1 grid gap-2 rounded-md border border-primary p-2">
                      <p className="whitespace-pre-wrap">{s.output}</p>
                      <LiveDecision
                        question={!!r.questions?.includes(id)}
                        disabled={!data.canWrite}
                        onDecide={(verb, text) =>
                          void post(`/runs/${r.id}/${verb}`, { nodeId: id, digest: s.ref, text })
                        }
                      />
                    </div>
                  )}
                {s.status === "waiting" && s.output === undefined && s.ref && (
                  <p>
                    {t("Waiting for your approval or its result under Actions or Specialists.")}
                  </p>
                )}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

function WatchFields({ trigger, onChange }: { trigger: Trigger; onChange: (t: Trigger) => void }) {
  const { t } = useI18n();
  const watch = trigger.watch!;
  const [text, setText] = useState(JSON.stringify(watch.input));
  const set = (patch: Partial<typeof watch>) =>
    onChange({ type: "watch", watch: { ...watch, ...patch } });
  return (
    <>
      <select
        className={select}
        aria-label={t("Tool")}
        value={watch.tool}
        onChange={(e) => set({ tool: e.target.value as typeof watch.tool })}
      >
        {["browser.read", "app.call", "mcp.call"].map((tool) => (
          <option key={tool} value={tool}>
            {tool}
          </option>
        ))}
      </select>
      <textarea
        className="w-full rounded-md border bg-background p-2 font-mono text-xs"
        aria-label={t("Action input (JSON)")}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          try {
            set({ input: JSON.parse(e.target.value) });
          } catch {
            // Keeps the last valid value while the text is being typed.
          }
        }}
      />
      <label className="flex items-center gap-1">
        {t("Check every (minutes)")}
        <input
          type="number"
          min={15}
          className={select}
          value={watch.everyMinutes}
          onChange={(e) => set({ everyMinutes: Number(e.target.value) })}
        />
      </label>
      <span>{t("Only reads that are allowed to run without approval can be watched.")}</span>
    </>
  );
}

function TriggerFields({
  trigger,
  workflows,
  onChange,
}: {
  workflows: { id: string; name: string }[];
  trigger: Trigger;
  onChange: (t: Trigger) => void;
}) {
  const { t } = useI18n();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const schedule = trigger.schedule ?? { at: "08:00", timezone: zone, days: [1, 2, 3, 4, 5] };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <select
        className={select}
        aria-label={t("Starts")}
        value={trigger.type}
        onChange={(e) => {
          const type = e.target.value as Trigger["type"];
          if (type === "schedule") onChange({ type, schedule });
          else if (type === "watch")
            onChange({
              type,
              watch: { tool: "browser.read", input: { url: "" }, everyMinutes: 60 },
            });
          else if (type === "after") onChange({ type, after: { workflowId: "", on: "completed" } });
          else onChange({ type });
        }}
      >
        <option value="manual">{t("When I run it")}</option>
        <option value="schedule">{t("On a schedule")}</option>
        <option value="webhook">{t("On a signed event")}</option>
        <option value="watch">{t("When something changes")}</option>
        <option value="after">{t("After another automation")}</option>
      </select>
      {trigger.type === "webhook" && (
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={trigger.source === "github"}
            onChange={(e) =>
              onChange(
                e.target.checked ? { type: "webhook", source: "github" } : { type: "webhook" },
              )
            }
          />
          {t("Sent by GitHub")}
        </label>
      )}
      {trigger.type === "watch" && <WatchFields trigger={trigger} onChange={onChange} />}
      {trigger.type === "after" && (
        <>
          <select
            className={select}
            aria-label={t("Automation to follow")}
            value={trigger.after!.workflowId}
            onChange={(e) =>
              onChange({ type: "after", after: { ...trigger.after!, workflowId: e.target.value } })
            }
          >
            <option value="">{t("Automation to follow")}</option>
            {workflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <select
            className={select}
            aria-label={t("Outcome")}
            value={trigger.after!.on}
            onChange={(e) =>
              onChange({
                type: "after",
                after: { ...trigger.after!, on: e.target.value as "completed" | "failed" },
              })
            }
          >
            <option value="completed">{t("completed")}</option>
            <option value="failed">{t("failed")}</option>
          </select>
        </>
      )}
      {trigger.type === "schedule" && (
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={schedule.cron !== undefined}
            onChange={(e) => {
              const { cron: _cron, ...simple } = schedule;
              onChange({
                type: "schedule",
                schedule: e.target.checked ? { ...simple, cron: "0 9 * * 1-5" } : simple,
              });
            }}
          />
          {t("Cron expression")}
        </label>
      )}
      {trigger.type === "schedule" && schedule.cron !== undefined && (
        <>
          <input
            className={`${select} font-mono`}
            aria-label={t("Minute hour day month weekday")}
            value={schedule.cron}
            onChange={(e) =>
              onChange({ type: "schedule", schedule: { ...schedule, cron: e.target.value } })
            }
          />
          <span>{schedule.timezone}</span>
        </>
      )}
      {trigger.type === "schedule" && schedule.cron === undefined && (
        <>
          <input
            type="time"
            className={select}
            aria-label={t("Time")}
            value={schedule.at}
            onChange={(e) =>
              onChange({ type: "schedule", schedule: { ...schedule, at: e.target.value } })
            }
          />
          <span>{schedule.timezone}</span>
          <label className="flex items-center gap-1">
            {t("Only on this date")}
            <input
              type="date"
              className={select}
              value={schedule.date ?? ""}
              onChange={(e) => {
                const { date: _date, ...repeating } = schedule;
                onChange({
                  type: "schedule",
                  schedule: e.target.value ? { ...repeating, date: e.target.value } : repeating,
                });
              }}
            />
          </label>
          {!schedule.date &&
            [0, 1, 2, 3, 4, 5, 6].map((day) => (
              <label key={day} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={schedule.days.includes(day)}
                  onChange={(e) =>
                    onChange({
                      type: "schedule",
                      schedule: {
                        ...schedule,
                        days: e.target.checked
                          ? [...schedule.days, day].sort()
                          : schedule.days.filter((d) => d !== day),
                      },
                    })
                  }
                />
                {new Date(Date.UTC(2023, 0, 1 + day)).toLocaleDateString(undefined, {
                  weekday: "short",
                  timeZone: "UTC",
                })}
              </label>
            ))}
        </>
      )}
    </div>
  );
}

const FIELDS: Record<NodeType, string[]> = {
  ai: ["instructions", "data"],
  agent: ["objective"],
  action: [],
  condition: ["left", "right"],
  approval: ["message"],
  notify: ["message"],
  wait: ["minutes"],
  code: ["code", "input"],
  recall: ["query", "source"],
  workflow: ["input"],
  each: ["items"],
  ask: ["message"],
  remember: ["content"],
  verify: ["left", "right"],
  format: ["template"],
  artifact: ["name", "content"],
};

function Inspector({
  node,
  definition,
  workflows,
  onChange,
  onRemove,
}: {
  node: WorkflowNode;
  definition: Definition;
  workflows: { id: string; name: string }[];
  onChange: (d: Definition) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const set = (key: string, value: unknown) =>
    onChange(updateNode(definition, node.id, { config: { ...node.config, [key]: value } }));
  const [advanced, setAdvanced] = useState(JSON.stringify(node.config["input"] ?? {}, null, 1));
  const branches: Branch[] =
    node.type === "condition" ? ["true", "false", "failure"] : ["success", "failure"];
  return (
    <div className="grid gap-2 rounded-md border p-2 text-sm">
      <Input
        aria-label={t("Step name")}
        value={node.label}
        onChange={(e) => onChange(updateNode(definition, node.id, { label: e.target.value }))}
      />
      {FIELDS[node.type].map((key) => (
        <label key={key} className="grid gap-1">
          {t(key)}
          <textarea
            className="rounded-md border bg-background p-2"
            value={String(node.config[key] ?? "")}
            onChange={(e) => set(key, key === "minutes" ? Number(e.target.value) : e.target.value)}
          />
        </label>
      ))}
      {(node.type === "recall" || node.type === "remember") && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={node.config["scope"] === "automation"}
            onChange={(e) => set("scope", e.target.checked ? "automation" : undefined)}
          />
          {t("Private to this automation")}
        </label>
      )}
      {(node.type === "workflow" || node.type === "each") && (
        <select
          className={select}
          aria-label={t("Automation to run")}
          value={String(node.config["workflowId"])}
          onChange={(e) => set("workflowId", e.target.value)}
        >
          <option value="">{t("Automation to run")}</option>
          {workflows.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      )}
      {(node.type === "condition" || node.type === "verify") && (
        <select
          className={select}
          aria-label={t("Comparison")}
          value={String(node.config["op"])}
          onChange={(e) => set("op", e.target.value)}
        >
          {OPERATORS.map((op) => (
            <option key={op} value={op}>
              {op}
            </option>
          ))}
        </select>
      )}
      {node.type === "action" && (
        <>
          <select
            className={select}
            aria-label={t("Tool")}
            value={String(node.config["tool"])}
            onChange={(e) => set("tool", e.target.value)}
          >
            {["browser.read", "browser.act", "app.call", "mcp.call"].map((tool) => (
              <option key={tool} value={tool}>
                {tool}
              </option>
            ))}
          </select>
          <label className="grid gap-1">
            {t("Action input (JSON)")}
            <textarea
              className="rounded-md border bg-background p-2 font-mono text-xs"
              value={advanced}
              onChange={(e) => {
                setAdvanced(e.target.value);
                try {
                  set("input", JSON.parse(e.target.value));
                } catch {
                  // Keeps the last valid value while the text is being typed.
                }
              }}
            />
          </label>
        </>
      )}
      <fieldset className="grid gap-1">
        <legend>{t("Then")}</legend>
        {definition.nodes
          .filter((n) => n.id !== node.id)
          .map((other) => {
            const edge = definition.edges.find((e) => e.from === node.id && e.to === other.id);
            return (
              <label key={other.id} className="flex items-center justify-between gap-2">
                {other.label} ({other.id})
                <select
                  className={select}
                  value={edge ? (edge.when ?? "success") : ""}
                  onChange={(e) =>
                    onChange(
                      e.target.value
                        ? connect(definition, node.id, other.id, e.target.value as Branch)
                        : disconnect(definition, node.id, other.id),
                    )
                  }
                >
                  <option value="">{t("Not connected")}</option>
                  {branches.map((b) => (
                    <option key={b} value={b}>
                      {t(b)}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
      </fieldset>
      <Button size="sm" variant="ghost" onClick={onRemove}>
        {t("Remove step")}
      </Button>
    </div>
  );
}
