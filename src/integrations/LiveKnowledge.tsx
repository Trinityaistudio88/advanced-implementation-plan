import { useEffect, useState } from "react";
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
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void knowledgeService
      .brief()
      .then((data) => {
        if (active) setBrief(data);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <section className="grid gap-2 rounded-xl border p-4">
      <h3 className="font-semibold">{t("Personal intelligence briefing")}</h3>
      {error ? (
        <p role="status">{t("Intelligence briefing unavailable")}</p>
      ) : !brief ? (
        <p role="status">{t("Loading")}</p>
      ) : (
        <>
          {!brief.due.length && !brief.approvals.length && (
            <p>{t("No personal tasks due within 24 hours or pending approvals.")}</p>
          )}
          {brief.due.map((r) => (
            <p key={r.id}>
              {r.overdue ? t("Overdue") : t("Due within 24 hours")}: {r.title} ·{" "}
              {new Date(r.due_at).toLocaleString()}
            </p>
          ))}
          {brief.approvals.map((r) => (
            <p key={r.id}>
              {t("Pending approval")}: {r.title}
            </p>
          ))}
          {(brief.due.length > 0 || brief.approvals.length > 0) && (
            <Button variant="outline" onClick={onTasks}>
              {t("Review tasks and approvals")}
            </Button>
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
      <h4 className="font-medium">{t("Connect two personal notes")}</h4>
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
