import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { Link } from "@tanstack/react-router";
import { useApp } from "@/store/store";
import type { OperationScope } from "@/domain/live-operations";
import type { InboxPreferences } from "@/domain/quiet-hours";
import { LiveInboxPreferences } from "./LiveInboxPreferences";
import { LivePush } from "./LivePush";
import { callApi } from "./api";

type Routine = {
  id: string;
  scope: OperationScope;
  title: string;
  next_at: string;
  enabled: boolean;
};
type Snapshot = {
  schedules: Routine[];
  canSchedule: boolean;
  scopedInbox?: boolean;
  notifications?: {
    id: string;
    scope?: OperationScope;
    title: string;
    body: string;
    read_at: string | null;
  }[];
  preferences?: InboxPreferences;
  emailAvailable?: boolean;
  push?: { publicKey: string | null };
  held?: number;
};
const api = (path = "", data?: object) => callApi("automation" + path, data);
export function LiveAutomation() {
  const scope = useApp((s): OperationScope =>
    s.context.mode === "business" ? "business" : "personal",
  );
  return <ScopedAutomation key={scope} scope={scope} />;
}
function ScopedAutomation({ scope }: { scope: OperationScope }) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [title, setTitle] = useState("");
  const [template, setTemplate] = useState("daily_brief");
  const [frequency, setFrequency] = useState("24");
  const [start, setStart] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      setSnapshot(await api("?scope=" + scope));
      setError("");
    } catch {
      setSnapshot(null);
      setError("unavailable");
    }
  }, [scope]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "request_failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-4 rounded-xl border p-4" aria-label={t("Live routines and inbox")}>
      <h3 className="font-semibold">
        {t("Live routines and inbox")} · {scope === "business" ? t("Business") : t("Personal")}
      </h3>
      <p className="text-xs text-muted-foreground">
        {t(
          "Approved routines run on the server. Results arrive in your current context’s notification center.",
        )}
      </p>
      {!snapshot ? (
        <p role="status">{t("Live automation unavailable.")}</p>
      ) : (
        <>
          {snapshot.canSchedule ? (
            <div className="grid gap-2">
              <Input
                aria-label={t("Routine name")}
                placeholder={t("Routine name")}
                value={title}
                maxLength={160}
                onChange={(e) => setTitle(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <select
                  className="rounded-md border bg-background p-2"
                  aria-label={t("Routine template")}
                  value={template}
                  onChange={(e) => setTemplate(e.target.value)}
                >
                  <option value="daily_brief">{t("Daily task briefing")}</option>
                  <option value="deadline_review">{t("Deadline review")}</option>
                </select>
                <select
                  className="rounded-md border bg-background p-2"
                  aria-label={t("Frequency")}
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value)}
                >
                  <option value="24">{t("Every 24 hours")}</option>
                  <option value="168">{t("Every 7 days")}</option>
                </select>
                <Input
                  className="max-w-64"
                  type="datetime-local"
                  aria-label={t("First run")}
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </div>
              <label className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                {t("I authorize this recurring internal routine.")}
              </label>
              <Button
                disabled={busy || !title.trim() || !start || !consent}
                onClick={() =>
                  void run(async () => {
                    await api("/create", {
                      requestId: crypto.randomUUID(),
                      title,
                      template,
                      scope,
                      cadenceHours: Number(frequency),
                      startAt: new Date(start).toISOString(),
                      approved: consent,
                    });
                    setTitle("");
                    setConsent(false);
                  })
                }
              >
                {t("Activate routine")}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("Recurring routines require Pro or Omni. Approved reminders remain available.")}
            </p>
          )}
          {snapshot.schedules
            .filter((s) => s.scope === scope)
            .map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 border-b py-2">
                <div>
                  <p>{s.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.enabled ? new Date(s.next_at).toLocaleString() : t("Cancelled")}
                  </p>
                </div>
                {s.enabled && snapshot.canSchedule && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await api("/cancel", { id: s.id });
                      })
                    }
                  >
                    {t("Cancel routine")}
                  </Button>
                )}
              </div>
            ))}
          {snapshot.scopedInbox ? (
            <Link to="/notifications" className="text-sm font-medium text-primary-text">
              {t("Open notification center")}
            </Link>
          ) : (
            <div className="grid gap-3">
              {snapshot.push && <LivePush publicKey={snapshot.push.publicKey} />}
              {snapshot.preferences && (
                <LiveInboxPreferences
                  saved={snapshot.preferences}
                  emailAvailable={snapshot.emailAvailable}
                  busy={busy}
                  onSave={(next) => void run(async () => void (await api("/preferences", next)))}
                />
              )}
              <h4 className="font-medium">{t("Private inbox")}</h4>
              {(snapshot.notifications ?? [])
                .filter((n) => n.scope === scope)
                .map((n) => (
                  <article key={n.id} className="rounded-lg border p-3">
                    <p className="font-medium">{n.title}</p>
                    <p className="whitespace-pre-wrap text-sm text-muted-foreground">{n.body}</p>
                    {!n.read_at && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await api("/read", { id: n.id });
                          })
                        }
                      >
                        {t("Mark as read")}
                      </Button>
                    )}
                  </article>
                ))}
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
