import { useEffect, useState } from "react";
import type { MemoryReview } from "@/domain/personal-intelligence";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import {
  knowledgeService,
  type Brief,
  type KnowledgeNote,
  type KnowledgeEdge,
  type KnowledgeMatch,
  type KnowledgeSuggestion,
} from "@/services/live-knowledge";

export function LivePersonalBrief({ onTasks }: { onTasks: () => void }) {
  const { t } = useI18n();
  const [brief, setBrief] = useState<Brief | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [startAt, setStartAt] = useState("");
  const [consent, setConsent] = useState(false);
  async function refresh(work?: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (work) await work();
      setBrief(await knowledgeService.brief());
    } catch (e) {
      setError(e instanceof Error ? e.message : "request_failed");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    void knowledgeService
      .brief()
      .then((data) => {
        if (active) setBrief(data);
      })
      .catch(() => {
        if (active) setError("unavailable");
      });
    return () => {
      active = false;
    };
  }, []);
  const labels = {
    overdue: t("Overdue"),
    due_today: t("Due within 24 hours"),
    approval: t("Pending approval"),
    due_week: t("Due within 7 days"),
    unscheduled: t("No deadline"),
  };
  const start = new Date(startAt);
  const validStart =
    Number.isFinite(start.getTime()) &&
    start.getTime() > Date.now() &&
    start.getTime() <= Date.now() + 366 * 86400000;
  return (
    <section className="grid gap-3 rounded-xl border p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t("Personal intelligence briefing")}</h3>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void refresh()}>
          {t("Refresh")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t("Intelligence briefing unavailable")}: {error}
        </p>
      )}
      {!brief ? (
        <p role="status">{t("Loading")}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {(
              [
                ["overdue", labels.overdue],
                ["dueToday", labels.due_today],
                ["dueWeek", t("Following six days")],
                ["approvals", labels.approval],
                ["unscheduled", labels.unscheduled],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-2xl font-semibold tabular-nums">{brief.counts[key]}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Last refreshed")}: {new Date(brief.generatedAt).toLocaleString()}
          </p>
          <h4 className="font-medium">{t("Recommended focus")}</h4>
          {!brief.focus.length && <p>{t("No personal priorities found")}</p>}
          {brief.focus.map((item) => (
            <div key={item.reason + item.id} className="rounded-lg border p-3">
              <p className="text-xs font-medium text-muted-foreground">{labels[item.reason]}</p>
              <p className="font-medium break-words">{item.title}</p>
              {item.at && <p className="text-xs">{new Date(item.at).toLocaleString()}</p>}
            </div>
          ))}
          {!!brief.focus.length && (
            <Button variant="outline" onClick={onTasks}>
              {t("Review tasks and approvals")}
            </Button>
          )}
          <h4 className="font-medium">{t("Daily personal briefing")}</h4>
          <p className="text-xs text-muted-foreground">
            {t(
              "An approved daily briefing delivers priorities to your private inbox. It does not approve tasks or call AI providers.",
            )}
          </p>
          {brief.schedules.length ? (
            brief.schedules.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
              >
                <div>
                  <p>{s.title}</p>
                  <p className="text-xs">
                    {t("Next briefing")}: {new Date(s.next_at).toLocaleString()}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void refresh(() => knowledgeService.cancelBrief(s.id))}
                >
                  {t("Cancel briefing")}
                </Button>
              </div>
            ))
          ) : (
            <>
              <label className="grid gap-1 text-sm">
                {t("First briefing time")}
                <Input
                  type="datetime-local"
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                {t("I approve a recurring private daily briefing")}
              </label>
              <Button
                disabled={busy || !consent || !validStart}
                onClick={() =>
                  void refresh(async () => {
                    await knowledgeService.scheduleBrief(
                      start.toISOString(),
                      t("Daily personal briefing"),
                    );
                    setConsent(false);
                    setStartAt("");
                  })
                }
              >
                {t("Activate daily briefing")}
              </Button>
            </>
          )}
        </>
      )}
    </section>
  );
}

export function LiveKnowledge({
  onSelect,
  selectedIds,
  memoryRevision,
}: {
  onSelect: (id: string) => void;
  selectedIds: string[];
  memoryRevision: string;
}) {
  const { t } = useI18n();
  const [notes, setNotes] = useState<KnowledgeNote[]>([]);
  const [edges, setEdges] = useState<KnowledgeEdge[]>([]);
  const [review, setReview] = useState<MemoryReview[]>([]);
  const [matches, setMatches] = useState<KnowledgeMatch[] | null>(null);
  const [suggestions, setSuggestions] = useState<KnowledgeSuggestion[] | null>(null);
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const [relation, setRelation] = useState("related");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const labels: Record<string, string> = {
    related: t("Related to"),
    preference: t("Preference"),
    supports: t("Supports"),
    contradicts: t("Contradicts"),
  };
  const matchLabels: Record<string, string> = {
    literal: t("Exact phrase"),
    keyword: t("Keyword match"),
    concept: t("Related concept"),
    relationship: t("Linked memory"),
  };
  async function refresh() {
    const data = await knowledgeService.load();
    setNotes(data.notes);
    setEdges(data.edges);
    setReview(data.review);
    setMatches(null);
    setSuggestions(null);
  }
  useEffect(() => {
    let active = true;
    void knowledgeService
      .load()
      .then((data) => {
        if (active) {
          setNotes(data.notes);
          setEdges(data.edges);
          setReview(data.review);
        }
      })
      .catch(() => {
        if (active) setError("unavailable");
      });
    return () => {
      active = false;
    };
  }, [memoryRevision]);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "request_failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-3 rounded-xl border p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t("Personal knowledge graph")}</h3>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(refresh)}>
          {t("Refresh")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(
          "Connect consented notes and retrieve related context. Nothing is sent to an AI model automatically.",
        )}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t("Knowledge request failed")}: {error}
        </p>
      )}
      <div className="grid gap-2">
        <Input
          value={q}
          maxLength={100}
          onChange={(e) => setQ(e.target.value)}
          aria-label={t("Search personal knowledge")}
        />
        <Button
          disabled={busy || q.trim().length < 2}
          onClick={() =>
            void run(async () => setMatches((await knowledgeService.retrieve(q)).results))
          }
        >
          {t("Retrieve context")}
        </Button>
      </div>
      {matches && (
        <div className="grid gap-2">
          {!matches.length && <p>{t("No matching personal notes")}</p>}
          {matches.map((m) => (
            <div key={m.id} className="grid gap-1 rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">
                {matchLabels[m.match] ?? m.match}
                {m.relation ? " · " + (labels[m.relation] ?? m.relation) : ""}
              </p>
              <p className="break-words whitespace-pre-wrap">{m.excerpt}</p>
              <Button
                size="sm"
                variant="outline"
                disabled={
                  selectedIds.includes(m.id) ||
                  selectedIds.length >= 5 ||
                  !notes.some((n) => n.id === m.id)
                }
                onClick={() => onSelect(m.id)}
              >
                {selectedIds.includes(m.id) ? t("Selected") : t("Select for next AI request")}
              </Button>
            </div>
          ))}
        </div>
      )}
      <section className="grid gap-2 rounded-lg border p-3">
        <h4 className="font-medium">{t("Memory quality review")}</h4>
        <p className="text-xs text-muted-foreground">
          {t(
            "Reviews compare your latest 100 consented personal notes. Nothing is merged or deleted automatically.",
          )}
        </p>
        {!review.length && <p>{t("No duplicate candidates or declared conflicts found")}</p>}
        {review.map((item) => (
          <div key={item.id} className="grid gap-2 rounded-lg border p-2">
            <p className="font-medium text-sm">
              {item.reason === "duplicate"
                ? t("Exact duplicate candidate")
                : t("Owner-declared contradiction")}
            </p>
            <p className="whitespace-pre-wrap break-words">{item.source}</p>
            <p className="whitespace-pre-wrap break-words border-t pt-2">{item.target}</p>
            {item.reason === "duplicate" && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setSource(item.sourceId);
                  setTarget(item.targetId);
                  setRelation("related");
                  setSuggestions(null);
                  document
                    .getElementById("memory-link-editor")
                    ?.scrollIntoView({ block: "nearest" });
                }}
              >
                {t("Review relationship")}
              </Button>
            )}
            {item.reason === "contradiction" && (
              <p className="text-xs text-muted-foreground">
                {t(
                  "Review or remove the existing conflict link below. No fact is treated as true automatically.",
                )}
              </p>
            )}
          </div>
        ))}
      </section>
      <h4 id="memory-link-editor" className="font-medium">
        {t("Connect two personal notes")}
      </h4>
      <select
        className="rounded-md border bg-background p-2"
        aria-label={t("Source memory")}
        value={source}
        onChange={(e) => {
          setSource(e.target.value);
          setSuggestions(null);
          setTarget("");
        }}
      >
        <option value="">{t("Source memory")}</option>
        {notes.map((n) => (
          <option key={n.id} value={n.id}>
            {n.content.slice(0, 120)}
          </option>
        ))}
      </select>
      <Button
        variant="outline"
        disabled={busy || !source}
        onClick={() =>
          void run(async () => setSuggestions((await knowledgeService.suggest(source)).results))
        }
      >
        {t("Find related or duplicate notes")}
      </Button>
      {suggestions && (
        <div className="grid gap-2">
          {!suggestions.length && <p>{t("No suggested relationships")}</p>}
          {suggestions.map((s) => (
            <div key={s.id} className="grid gap-1 border rounded p-2">
              <p className="text-xs text-muted-foreground">
                {s.reason === "duplicate"
                  ? t("Exact duplicate candidate")
                  : t("Related note candidate")}
              </p>
              <p className="whitespace-pre-wrap break-words">{s.excerpt}</p>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !notes.some((n) => n.id === s.id)}
                onClick={() => {
                  setTarget(s.id);
                  setRelation("related");
                }}
              >
                {t("Use as relationship target")}
              </Button>
            </div>
          ))}
        </div>
      )}
      <select
        className="rounded-md border bg-background p-2"
        aria-label={t("Relationship")}
        value={relation}
        onChange={(e) => setRelation(e.target.value)}
      >
        {Object.entries(labels).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      <select
        className="rounded-md border bg-background p-2"
        aria-label={t("Target memory")}
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      >
        <option value="">{t("Target memory")}</option>
        {notes
          .filter((n) => n.id !== source)
          .map((n) => (
            <option key={n.id} value={n.id}>
              {n.content.slice(0, 120)}
            </option>
          ))}
      </select>
      <Button
        disabled={busy || !source || !target || source === target}
        onClick={() =>
          void run(async () => {
            await knowledgeService.link(source, target, relation);
            setSource("");
            setTarget("");
            await refresh();
          })
        }
      >
        {t("Save relationship")}
      </Button>
      {edges.map((e) => (
        <div key={e.id} className="grid gap-1 rounded-lg border p-3">
          <p className="break-words">{e.source}</p>
          <p className="text-xs font-semibold">{labels[e.relation] ?? e.relation}</p>
          <p className="break-words">{e.target}</p>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await knowledgeService.unlink(e.id);
                await refresh();
              })
            }
          >
            {t("Remove relationship")}
          </Button>
        </div>
      ))}
    </section>
  );
}
