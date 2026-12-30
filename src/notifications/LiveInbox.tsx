import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageHeader, Pill, Section, StateView, Surface } from "@/design-system/ui";
import type { LiveInboxSnapshot } from "@/domain/live-inbox";
import type { OperationScope } from "@/domain/live-operations";
import { formatRelative, useI18n } from "@/i18n";
import { LiveInboxPreferences } from "@/integrations/LiveInboxPreferences";
import { LivePush } from "@/integrations/LivePush";
import { liveInbox } from "@/services";
import { useApp } from "@/store/store";

export function LiveInbox() {
  const scope = useApp((s): OperationScope =>
    s.context.mode === "business" ? "business" : "personal",
  );
  return <ScopedInbox key={scope} scope={scope} />;
}

function ScopedInbox({ scope }: { scope: OperationScope }) {
  const { t, lang } = useI18n();
  const [snapshot, setSnapshot] = useState<LiveInboxSnapshot | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mutationError, setMutationError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const reload = () => setRevision((n) => n + 1);
  useEffect(() => {
    let active = true;
    let latest = 0;
    const refresh = async () => {
      const sequence = ++latest;
      try {
        const data = await liveInbox.list(scope);
        if (active && sequence === latest) {
          setSnapshot(data);
          setError(false);
        }
      } catch {
        if (active && sequence === latest) {
          setSnapshot(null);
          setError(true);
        }
      }
    };
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [scope, revision]);
  const mutate = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMutationError(false);
    try {
      await fn();
    } catch {
      setMutationError(true);
    } finally {
      reload();
      setBusy(false);
    }
  };
  const notices = (snapshot?.notifications ?? []).filter((n) => !unreadOnly || !n.read_at);
  return (
    <>
      <PageHeader
        eyebrow={t("Notifications")}
        title={t("What needs you")}
        description={
          scope === "personal"
            ? t("Your personal inbox, delivered by the server.")
            : t("Your business inbox, delivered by the server.")
        }
        actions={
          <Button variant="secondary" disabled={busy} onClick={reload}>
            {t("Refresh")}
          </Button>
        }
      />
      {mutationError ? (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {t("The change could not be confirmed. Check the refreshed list before trying again.")}
        </p>
      ) : null}
      {!snapshot ? (
        error ? (
          <StateView
            kind="error"
            title={t("Could not load your inbox")}
            description={t("Check your connection, active plan and pause status.")}
            action={<Button onClick={reload}>{t("Try again")}</Button>}
          />
        ) : (
          <StateView kind="loading" title={t("Loading your inbox")} />
        )
      ) : (
        <>
          <Surface className="mb-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-display text-3xl">{snapshot.unread}</p>
                <p className="text-sm text-muted-foreground">{t("Unread")}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant={unreadOnly ? "default" : "secondary"}
                  onClick={() => setUnreadOnly((value) => !value)}
                >
                  {unreadOnly ? t("Show all") : t("Unread only")}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || !snapshot.unread}
                  onClick={() => void mutate(() => liveInbox.readAll(scope))}
                >
                  {t("Mark all as read")}
                </Button>
              </div>
            </div>
            {snapshot.held > 0 ? (
              <p role="status" className="mt-3 text-xs text-muted-foreground">
                {t("Held until quiet hours end")}: {snapshot.held}
              </p>
            ) : null}
            <Link
              to="/actions"
              search={{ tab: "approvals", view: "tasks" }}
              className="mt-3 inline-flex text-sm font-medium text-primary-text"
            >
              {t("Review pending approvals")}
            </Link>
          </Surface>
          <Section>
            {notices.length ? (
              <ul className="grid gap-2">
                {notices.map((notice) => (
                  <li key={notice.id} className="surface grid gap-3 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="break-words font-medium">{notice.title}</p>
                          {!notice.read_at ? <Pill tone="primary">{t("Unread")}</Pill> : null}
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                          {notice.body}
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {formatRelative(notice.created_at, lang)}
                      </p>
                    </div>
                    {!notice.read_at ? (
                      <Button
                        className="justify-self-start"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void mutate(() => liveInbox.read(scope, notice.id))}
                      >
                        {t("Mark as read")}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <StateView
                kind="empty"
                title={
                  unreadOnly ? t("No unread notices in the latest results") : t("No notifications")
                }
              />
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              {t(
                "Showing up to 100 recent notices. Mark all as read affects only released notices in this context.",
              )}
            </p>
          </Section>
          <Section
            title={t("Notifications and quiet hours")}
            description={t(
              "Delivery preferences apply to your whole account, not just this inbox.",
            )}
          >
            <Surface className="grid gap-5">
              <LivePush publicKey={snapshot.push.publicKey} />
              <LiveInboxPreferences
                saved={snapshot.preferences}
                emailAvailable={snapshot.emailAvailable}
                busy={busy}
                onSave={(next) => void mutate(() => liveInbox.savePreferences(next))}
              />
            </Surface>
          </Section>
        </>
      )}
    </>
  );
}
