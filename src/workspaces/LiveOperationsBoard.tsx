import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Pill, StateView, Surface } from "@/design-system/ui";
import {
  OPERATION_TITLE_LIMIT,
  summarizeOperations,
  type OperationItem,
  type OperationKind,
  type OperationScope,
} from "@/domain/live-operations";
import { formatDate, useI18n } from "@/i18n";
import { liveOperations } from "@/services";

const localDate = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function LiveOperationsBoard({ scope }: { scope: OperationScope }) {
  const { t, lang } = useI18n();
  const [items, setItems] = useState<OperationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mutationError, setMutationError] = useState(false);
  const [kind, setKind] = useState<OperationKind>("task");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [editing, setEditing] = useState<OperationItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDate, setEditDate] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    void liveOperations.list(scope).then(
      (value) => {
        if (active) {
          setItems(value);
          setLoading(false);
        }
      },
      () => {
        if (active) {
          setItems([]);
          setError(true);
          setLoading(false);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [scope, revision]);
  const refresh = () => setRevision((n) => n + 1);
  const change = async (action: () => Promise<void>) => {
    setBusy(true);
    setMutationError(false);
    try {
      await action();
    } catch {
      setMutationError(true);
      refresh();
    } finally {
      setBusy(false);
    }
  };
  const stats = summarizeOperations(items, Date.now());
  const kindLabel = (value: OperationKind) =>
    value === "goal" ? t("Goal") : value === "reminder" ? t("Reminder") : t("Task");
  const beginEdit = (item: OperationItem) => {
    setEditing(item);
    setEditTitle(item.title);
    setEditDate(localDate(item.due_at));
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {t("Saved on your server. Only tasks, goals and reminders are connected here.")}
        </p>
        <Button variant="secondary" size="sm" disabled={busy || loading} onClick={refresh}>
          <RefreshCw aria-hidden /> {t("Refresh")}
        </Button>
      </div>
      {mutationError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("The change could not be confirmed. Check the refreshed list before trying again.")}
        </p>
      ) : null}
      {loading ? (
        <StateView kind="loading" title={t("Loading your workspace")} />
      ) : error ? (
        <StateView
          kind="error"
          title={t("Could not load your workspace")}
          description={t("Check your connection, active plan and pause status.")}
          action={<Button onClick={refresh}>{t("Try again")}</Button>}
        />
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-3">
            {[
              [stats.open, t("Open")],
              [stats.overdue, t("Due or overdue")],
              [stats.completed, t("Completed")],
            ].map(([value, label]) => (
              <Surface key={label} className="p-4">
                <dd className="font-display text-2xl">{value}</dd>
                <dt className="text-xs text-muted-foreground">{label}</dt>
              </Surface>
            ))}
          </dl>
          <Surface>
            <form
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (busy || !title.trim() || (kind === "reminder" && !date)) return;
                void change(async () => {
                  await liveOperations.create(
                    scope,
                    kind,
                    title,
                    date ? new Date(date).toISOString() : null,
                  );
                  setTitle("");
                  setDate("");
                  refresh();
                });
              }}
            >
              <div className="grid gap-1">
                <Label htmlFor="live-kind">{t("Type")}</Label>
                <select
                  id="live-kind"
                  className="h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  value={kind}
                  disabled={busy}
                  onChange={(event) => setKind(event.target.value as OperationKind)}
                >
                  <option value="task">{t("Task")}</option>
                  <option value="goal">{t("Goal")}</option>
                  <option value="reminder">{t("Reminder")}</option>
                </select>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="live-date">{t("Date")}</Label>
                <Input
                  id="live-date"
                  type="datetime-local"
                  value={date}
                  required={kind === "reminder"}
                  disabled={busy}
                  onChange={(event) => setDate(event.target.value)}
                />
              </div>
              <div className="grid gap-1 sm:col-span-2">
                <Label htmlFor="live-title">{t("Title")}</Label>
                <Input
                  id="live-title"
                  value={title}
                  maxLength={OPERATION_TITLE_LIMIT}
                  required
                  disabled={busy}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
              <Button
                type="submit"
                disabled={busy || !title.trim() || (kind === "reminder" && !date)}
              >
                {t("Add")}
              </Button>
            </form>
          </Surface>
          {items.length === 0 ? (
            <StateView kind="empty" title={t("No items yet")} />
          ) : (
            <ul className="grid gap-3">
              {items.map((item) => (
                <li key={item.id} className="surface grid gap-3 p-4">
                  {editing?.id === item.id ? (
                    <form
                      className="grid gap-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (busy || !editTitle.trim() || (item.kind === "reminder" && !editDate))
                          return;
                        void change(async () => {
                          const saved = await liveOperations.update({
                            id: item.id,
                            scope,
                            title: editTitle,
                            dueAt: editDate ? new Date(editDate).toISOString() : null,
                          });
                          setItems((rows) =>
                            rows.map((row) => (row.id === saved.id ? saved : row)),
                          );
                          setEditing(null);
                        });
                      }}
                    >
                      <Label htmlFor="live-edit-title">{t("Title")}</Label>
                      <Input
                        id="live-edit-title"
                        value={editTitle}
                        maxLength={OPERATION_TITLE_LIMIT}
                        required
                        disabled={busy}
                        onChange={(event) => setEditTitle(event.target.value)}
                      />
                      <Label htmlFor="live-edit-date">{t("Date")}</Label>
                      <Input
                        id="live-edit-date"
                        type="datetime-local"
                        value={editDate}
                        required={item.kind === "reminder"}
                        disabled={busy}
                        onChange={(event) => setEditDate(event.target.value)}
                      />
                      <div className="flex gap-2">
                        <Button type="submit" disabled={busy}>
                          {t("Save")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => setEditing(null)}
                        >
                          {t("Cancel")}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-2">
                        <Pill>{kindLabel(item.kind)}</Pill>
                        {item.completed_at ? <Pill>{t("Completed")}</Pill> : null}
                      </div>
                      <p className="break-words text-sm font-medium">{item.title}</p>
                      {item.due_at ? (
                        <p className="text-xs text-muted-foreground">
                          {formatDate(item.due_at, lang, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void change(async () => {
                              const saved = await liveOperations.update({
                                id: item.id,
                                scope,
                                completed: !item.completed_at,
                              });
                              setItems((rows) =>
                                rows.map((row) => (row.id === saved.id ? saved : row)),
                              );
                            })
                          }
                        >
                          {item.completed_at ? t("Reopen") : t("Complete")}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => beginEdit(item)}
                        >
                          {t("Edit")}
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            {t(
              "Showing up to 100 recent server items. Reminders are stored deadlines, not guaranteed push alerts.",
            )}
          </p>
        </>
      )}
    </div>
  );
}
