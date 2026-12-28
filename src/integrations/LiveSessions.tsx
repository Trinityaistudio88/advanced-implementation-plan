import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

type Session = { id: string; created_at: string; expires_at: string; current: boolean };

export function LiveSessions() {
  const { t, lang } = useI18n();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function refresh() {
    const response = await callApi("guardian/sessions");
    setSessions(response.sessions);
  }
  useEffect(() => {
    void refresh().catch(() => setError("sessions_unavailable"));
  }, []);
  async function revoke(id: string) {
    if (busy || !window.confirm(t("Sign out the selected sessions?"))) return;
    setBusy(true);
    setError("");
    try {
      await callApi("guardian/sessions/revoke", { id });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "request_failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-3 rounded-xl border p-4" aria-label={t("Active sessions")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t("Active sessions")}</h3>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !sessions?.some((session) => !session.current)}
          onClick={() => void revoke("others")}
        >
          {t("Sign out other sessions")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          "Manage signed-in devices. Revocation blocks new requests and disables their push notifications.",
        )}
      </p>
      {sessions?.map((session) => (
        <div
          key={session.id}
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"
        >
          <div>
            <p className="text-sm font-medium">
              {session.current ? t("Current session") : t("Other session")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("Signed in")} · {new Date(session.created_at).toLocaleString(lang)}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("Expires")} · {new Date(session.expires_at).toLocaleString(lang)}
            </p>
          </div>
          {!session.current && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void revoke(session.id)}
            >
              {t("Revoke session")}
            </Button>
          )}
        </div>
      ))}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
