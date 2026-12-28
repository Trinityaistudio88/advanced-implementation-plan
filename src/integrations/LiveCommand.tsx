import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { LiveDecision } from "./LiveDecision";
import { TrinityPulse } from "@/pulse/TrinityPulse";
import { callApi } from "./api";

interface Command {
  paused: boolean;
  workers?: { name: string; seenAt: string | null; alive: boolean }[];
  recovery?: { suspended: number; unknown: number; stuck: number };
  upcoming?: { name: string; next_at: string }[];
  runs: { running: number; waiting: number; failed: number; completed: number };
  attention: {
    kind: "approval" | "question" | "action" | "failed";
    id: string;
    title: string;
    node_id: string | null;
    digest: string | null;
    shown: string | null;
    risk: number;
  }[];
  automations: number;
  authorizations: number;
  objectives: { id: string; title: string; progress: { met: number; total: number } }[];
}

const KINDS = {
  approval: "Needs your approval",
  question: "Has a question for you",
  action: "Action waiting",
  failed: "Failed",
} as const;

type Item = Command["attention"][number];

function pulse(data: Command | null) {
  if (!data) return "disconnected" as const;
  if (data.paused) return "offline" as const;
  if (data.attention.some((a) => a.kind !== "failed")) return "awaiting_approval" as const;
  if (data.runs.running) return "executing" as const;
  return data.runs.failed ? ("error" as const) : ("idle" as const);
}

export function LiveCommand() {
  const { t } = useI18n();
  const [data, setData] = useState<Command | null>(null);
  const refresh = useCallback(async () => {
    try {
      setData(await callApi("command"));
    } catch {
      setData(null);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const [notice, setNotice] = useState("");
  const decide = async (a: Item, verb: "approve" | "reject" | "answer", text?: string) => {
    try {
      setNotice("");
      if (a.kind === "approval" || a.kind === "question")
        await callApi(`studio/runs/${a.id}/${verb}`, {
          nodeId: a.node_id,
          digest: a.digest,
          text,
        });
      else
        await callApi(
          `actions/${a.id}/${verb === "approve" ? "approve" : "cancel"}`,
          verb === "approve" ? { digest: a.digest } : {},
        );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "request_failed");
    }
    await refresh();
  };

  const counts = data && [
    [t("Running now"), data.runs.running],
    [t("Waiting"), data.runs.waiting],
    [t("Completed today"), data.runs.completed],
    [t("Failed today"), data.runs.failed],
    [t("Active automations"), data.automations],
    [t("Standing authorizations"), data.authorizations],
  ];
  return (
    <section className="grid gap-3 rounded-xl border p-4 text-sm" aria-label={t("Command Center")}>
      <div className="flex items-center gap-2">
        <TrinityPulse state={pulse(data)} className="size-12 shrink-0" />
        <h3 className="mr-auto font-semibold">{t("Command Center")}</h3>
        <Button size="sm" variant="ghost" onClick={() => void refresh()}>
          {t("Refresh")}
        </Button>
      </div>
      {!data ? (
        <p role="status">{t("Live automation unavailable.")}</p>
      ) : (
        <>
          {data.paused && (
            <p role="status" className="text-destructive">
              {t("Everything is stopped")}
            </p>
          )}
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {counts!.map(([label, value]) => (
              <div key={label} className="rounded-md border p-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          {notice && (
            <p role="status" className="text-destructive">
              {notice}
            </p>
          )}
          {data.workers && (
            <p>
              <span className="text-muted-foreground">{t("Background services")}: </span>
              {data.workers
                .map((w) => `${w.name} ${w.alive ? t("running") : t("not responding")}`)
                .join(" · ")}
            </p>
          )}
          {data.recovery && Object.values(data.recovery).some((n) => n > 0) && (
            <p role="status">
              {t("Needs recovery")}: {data.recovery.suspended} {t("paused after failures")} ·{" "}
              {data.recovery.unknown} {t("with unknown outcome")} · {data.recovery.stuck}{" "}
              {t("not picked up")}
            </p>
          )}
          {!!data.upcoming?.length && (
            <ul className="grid gap-1 text-muted-foreground">
              {data.upcoming.map((u) => (
                <li key={u.name + u.next_at}>
                  {t("Next")}: {u.name} · {new Date(u.next_at).toLocaleString()}
                </li>
              ))}
            </ul>
          )}
          {data.attention.length === 0 ? (
            <p>{t("Nothing needs you right now.")}</p>
          ) : (
            <ul className="grid gap-1">
              {data.attention.map((a) => (
                <li key={a.kind + a.id + a.node_id} className="grid gap-1 rounded-md border p-2">
                  <span>
                    <strong>{t(KINDS[a.kind])}</strong>: {a.title}
                  </span>
                  {a.shown && (
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all text-xs">
                      {a.shown}
                    </pre>
                  )}
                  {a.kind !== "failed" &&
                    (a.risk < 4 ? (
                      <LiveDecision
                        question={a.kind === "question"}
                        onDecide={(verb, text) => void decide(a, verb, text)}
                      />
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{t("High risk: confirm it under Actions.")}</span>
                        <Button size="sm" variant="ghost" onClick={() => void decide(a, "reject")}>
                          {t("Reject")}
                        </Button>
                      </div>
                    ))}
                </li>
              ))}
            </ul>
          )}
          {data.objectives.map((o) => (
            <div key={o.id} className="flex gap-2">
              <span className="mr-auto">{o.title}</span>
              <span>
                {o.progress.met}/{o.progress.total}
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
