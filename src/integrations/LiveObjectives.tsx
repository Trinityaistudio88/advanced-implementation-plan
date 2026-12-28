import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { canComplete, type Criterion } from "@/domain/objectives";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

interface Objective {
  id: string;
  title: string;
  status: string;
  deadline: string | null;
  next_action: string;
  priority: number;
  risks: string;
  criteria: Criterion[];
  progress: { met: number; total: number };
  workflowIds: string[];
  triggers?: Record<string, number | null>;
  evidence: { id: string; name: string; updated_at: string }[];
  autopilot_per_day?: number | null;
  autopilot_until?: string | null;
}

const select = "rounded-md border bg-background p-2 text-sm";

export function LiveObjectives() {
  const { t } = useI18n();
  const [items, setItems] = useState<Objective[]>([]);
  const [workflows, setWorkflows] = useState<{ id: string; name: string }[]>([]);
  const [title, setTitle] = useState("");
  const [criteria, setCriteria] = useState("");
  const [deadline, setDeadline] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [verdicts, setVerdicts] = useState<
    Record<string, { index: number; supported: boolean; reason: string }[]>
  >({});

  const refresh = useCallback(async () => {
    const [list, studio] = await Promise.all([callApi("objectives"), callApi("studio")]);
    setItems(list.objectives ?? []);
    setWorkflows(studio.workflows ?? []);
  }, []);
  const run = useCallback(
    async (path?: string, body?: object) => {
      try {
        setNotice("");
        if (path) await callApi(path, body);
        await refresh();
        return true;
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "request_failed");
        return false;
      }
    },
    [refresh],
  );
  useEffect(() => {
    void run();
  }, [run]);

  return (
    <section className="grid gap-3 rounded-xl border p-4 text-sm" aria-label={t("Objectives")}>
      <h3 className="font-semibold">{t("Objectives")}</h3>
      <p className="text-muted-foreground">
        {t("An objective is completed only when every criterion has a completed run as evidence.")}
      </p>
      <Input aria-label={t("Objective")} value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea
        aria-label={t("Success criteria (one per line)")}
        placeholder={t("Success criteria (one per line)")}
        className="min-h-20 rounded-md border bg-background p-2"
        value={criteria}
        onChange={(e) => setCriteria(e.target.value)}
      />
      <Input
        type="date"
        aria-label={t("Deadline")}
        value={deadline}
        onChange={(e) => setDeadline(e.target.value)}
      />
      <Button
        size="sm"
        disabled={!title.trim() || !criteria.trim()}
        onClick={() =>
          void run("objectives", {
            title,
            criteria: criteria.split("\n").filter((line) => line.trim()),
            deadline: deadline || null,
          }).then((ok) => {
            if (!ok) return;
            setTitle("");
            setCriteria("");
            setDeadline("");
          })
        }
      >
        {t("Create objective")}
      </Button>
      {notice && (
        <p role="status" className="text-destructive">
          {notice}
        </p>
      )}
      {items.map((o) => {
        const open = o.status === "active";
        const post = (verb: string, body: object = {}) => run(`objectives/${o.id}/${verb}`, body);
        return (
          <article key={o.id} className="grid gap-2 rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="mr-auto">{o.title}</strong>
              <span>{t(o.status)}</span>
              {o.deadline && <span>{o.deadline}</span>}
              <span>
                {t("Criteria met")}: {o.progress.met}/{o.progress.total}
              </span>
            </div>
            {o.criteria.map((c, index) => (
              <div key={index} className="flex flex-wrap items-center gap-2">
                <span className="mr-auto">
                  {c.runId ? "✓" : "○"} {c.text}
                </span>
                {c.runId && (
                  <code className="text-xs">
                    {t("Evidence")}: {c.runId.slice(0, 8)}
                  </code>
                )}
                {verdicts[o.id]
                  ?.filter((v) => v.index === index)
                  .map((v) => (
                    <span key={v.index} role="status" className="basis-full text-muted-foreground">
                      {v.supported ? t("Evidence supports this") : t("Evidence does not show this")}
                      : {v.reason}
                    </span>
                  ))}
                {open && !c.runId && o.evidence.length > 0 && (
                  <select
                    className={select}
                    aria-label={`${t("Choose a completed run as evidence")}: ${c.text}`}
                    value=""
                    onChange={(e) => void post("evidence", { index, runId: e.target.value })}
                  >
                    <option value="">{t("Choose a completed run as evidence")}</option>
                    {o.evidence.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · {new Date(r.updated_at).toLocaleString()}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ))}
            {open && (
              <>
                <select
                  className={select}
                  aria-label={t("Link an automation")}
                  value=""
                  onChange={(e) => void post("link", { workflowId: e.target.value })}
                >
                  <option value="">{t("Link an automation")}</option>
                  {workflows
                    .filter((w) => !o.workflowIds.includes(w.id))
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                </select>
                {o.deadline &&
                  o.workflowIds.map((workflowId) => {
                    const name = workflows.find((w) => w.id === workflowId)?.name;
                    if (!name) return null;
                    return (
                      <label key={workflowId} className="grid gap-1">
                        {t("Run “{name}” before the deadline", { name })}
                        <select
                          className={select}
                          value={o.triggers?.[workflowId] ?? ""}
                          onChange={(e) =>
                            void post("link", {
                              workflowId,
                              daysBefore: e.target.value === "" ? null : Number(e.target.value),
                            })
                          }
                        >
                          <option value="">{t("Off")}</option>
                          {[0, 1, 3, 7].map((n) => (
                            <option key={n} value={n}>
                              {t("{n} days before", { n })}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                <label className="flex items-center gap-2">
                  {t("Priority")}
                  <select
                    className={select}
                    value={o.priority}
                    onChange={(e) => void post("update", { priority: Number(e.target.value) })}
                  >
                    <option value={1}>{t("High")}</option>
                    <option value={2}>{t("Normal")}</option>
                    <option value={3}>{t("Low")}</option>
                  </select>
                </label>
                <Input
                  aria-label={t("Risks")}
                  placeholder={t("Risks")}
                  defaultValue={o.risks}
                  maxLength={2000}
                  onBlur={(e) => {
                    if (e.target.value !== o.risks) void post("update", { risks: e.target.value });
                  }}
                />
                <Input
                  aria-label={t("Next action")}
                  placeholder={t("Next action")}
                  value={notes[o.id] ?? o.next_action}
                  onChange={(e) => setNotes({ ...notes, [o.id]: e.target.value })}
                />
                <div className="flex flex-wrap items-center gap-2">
                  {o.autopilot_until && new Date(o.autopilot_until) > new Date() ? (
                    <>
                      <span role="status">
                        {t("Running on its own until")}{" "}
                        {new Date(o.autopilot_until).toLocaleDateString()} · {o.autopilot_per_day}{" "}
                        {t("runs a day at most")}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void post("autopilot", { perDay: 0, days: 0 })}
                      >
                        {t("Stop")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!o.workflowIds.length}
                      onClick={() => void post("autopilot", { perDay: 4, days: 7 })}
                    >
                      {t("Run on its own for 7 days, 4 times a day")}
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void post("update", { nextAction: notes[o.id] ?? o.next_action })
                    }
                  >
                    {t("Save next action")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!o.progress.met}
                    onClick={() =>
                      void callApi(`objectives/${o.id}/verify`, {}).then(
                        (r) => setVerdicts((v) => ({ ...v, [o.id]: r.verdicts })),
                        (e) => setNotice(e instanceof Error ? e.message : "request_failed"),
                      )
                    }
                  >
                    {t("Check evidence")}
                  </Button>
                  <Button
                    size="sm"
                    disabled={!canComplete(o.criteria)}
                    onClick={() => void post("complete")}
                  >
                    {t("Complete objective")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void post("abandon")}>
                    {t("Abandon")}
                  </Button>
                </div>
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
