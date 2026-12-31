import { useEffect, useState } from "react";
import { foregroundRefresh } from "@/integrations/foreground-refresh";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageHeader, Pill, StateView } from "@/design-system/ui";
import { projectActivity, type HistoryEntry } from "@/domain/live-inbox";
import type { OperationScope } from "@/domain/live-operations";
import { formatRelative, useI18n } from "@/i18n";
import { liveInbox } from "@/services";
import { useApp } from "@/store/store";

export function LiveActivity() {
  const scope = useApp((s): OperationScope =>
    s.context.mode === "business" ? "business" : "personal",
  );
  return <ScopedActivity key={scope} scope={scope} />;
}
function ScopedActivity({ scope }: { scope: OperationScope }) {
  const { t, lang } = useI18n();
  const [rows, setRows] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((n) => n + 1);
  useEffect(() => {
    let active = true;
    setRows(null);
    setError(false);
    const stop = foregroundRefresh(async () => {
      try {
        const data = await liveInbox.activity(scope);
        if (active) {
          setRows(projectActivity(data));
          setError(false);
        }
      } catch {
        if (active) {
          setRows(null);
          setError(true);
        }
      }
    });
    return () => {
      active = false;
      stop();
    };
  }, [scope, revision]);
  const label = (kind: HistoryEntry["kind"]) => {
    switch (kind) {
      case "pending":
        return t("Plan awaiting approval");
      case "approved":
        return t("Approved plan");
      case "rejected":
        return t("Rejected plan");
      case "completed":
        return t("Completed item");
      case "routine":
        return t("Routine executed");
    }
  };
  return (
    <>
      <PageHeader
        eyebrow={t("Activity")}
        title={t("Action history")}
        description={t(
          "Server records for the current context: plans, currently completed items and executed internal routines.",
        )}
        actions={
          <Button variant="secondary" onClick={refresh}>
            {t("Refresh")}
          </Button>
        }
      />
      {error ? (
        <StateView
          kind="error"
          title={t("Could not load activity")}
          description={t("Check your connection, active plan and pause status.")}
          action={<Button onClick={refresh}>{t("Try again")}</Button>}
        />
      ) : rows === null ? (
        <StateView kind="loading" title={t("Loading activity")} />
      ) : rows.length === 0 ? (
        <StateView kind="empty" title={t("No activity recorded.")} />
      ) : (
        <ul className="grid">
          {rows.map((entry) => (
            <li
              key={entry.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-hairline py-4 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="break-words text-sm font-medium">{entry.title}</p>
                <p className="mt-1">
                  <Pill>{label(entry.kind)}</Pill>
                </p>
              </div>
              <p className="text-xs text-muted-foreground">{formatRelative(entry.at, lang)}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-muted-foreground">
        {t(
          "Up to 100 records. Plan timestamps show when the plans were created; this is not a complete security audit.",
        )}
      </p>
      <Link
        to="/actions"
        search={{ tab: "history", view: "tasks" }}
        className="mt-4 inline-flex text-sm font-medium text-primary-text"
      >
        {t("Open advanced action and workflow history")}
      </Link>
    </>
  );
}
