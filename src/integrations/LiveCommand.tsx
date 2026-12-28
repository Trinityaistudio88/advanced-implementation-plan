import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

interface Command {
  paused: boolean;
  runs: { running: number; waiting: number; failed: number; completed: number };
  attention: { kind: "approval" | "action" | "failed"; id: string; title: string }[];
  automations: number;
  authorizations: number;
  objectives: { id: string; title: string; progress: { met: number; total: number } }[];
}

const KINDS = {
  approval: "Needs your approval",
  action: "Action waiting",
  failed: "Failed",
} as const;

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
          {data.attention.length === 0 ? (
            <p>{t("Nothing needs you right now.")}</p>
          ) : (
            <ul className="grid gap-1">
              {data.attention.map((a) => (
                <li key={a.kind + a.id}>
                  <strong>{t(KINDS[a.kind])}</strong>: {a.title}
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
