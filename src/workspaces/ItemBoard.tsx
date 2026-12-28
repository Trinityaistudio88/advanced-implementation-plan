import { useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  EyeOff,
  MoreHorizontal,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ProgressBar, StateView } from "@/design-system/ui";
import type { Scope, WorkspaceItem } from "@/domain/types";
import { formatDate, useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { useApp } from "@/store/store";
import type { CategoryDef } from "./categories";

const toLocalInput = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function EditDialog({
  item,
  def,
  onClose,
}: {
  item: WorkspaceItem;
  def: CategoryDef;
  onClose: () => void;
}) {
  const { t, tx } = useI18n();
  const [title, setTitle] = useState(tx(item.title));
  const [detail, setDetail] = useState(tx(item.detail));
  const [date, setDate] = useState(toLocalInput(item.date));
  const [progress, setProgress] = useState(String(item.progress ?? 0));
  const [value, setValue] = useState(item.value ?? "");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Edit item")}</DialogTitle>
          <DialogDescription>{t(def.label)}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            services.workspace.updateItem(item.id, {
              title: title.trim(),
              detail: detail.trim(),
              ...(def.dated && date ? { date: new Date(date).toISOString() } : {}),
              ...(def.progress
                ? { progress: Math.max(0, Math.min(100, Number(progress) || 0)) }
                : {}),
              ...(def.value ? { value: value.trim() } : {}),
            });
            onClose();
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="it-title">{t("Title")}</Label>
            <Input
              id="it-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="it-detail">{t("Notes")}</Label>
            <Textarea
              id="it-detail"
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              rows={3}
            />
          </div>
          {def.dated ? (
            <div className="grid gap-2">
              <Label htmlFor="it-date">{t("Date")}</Label>
              <Input
                id="it-date"
                type="datetime-local"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          ) : null}
          {def.progress ? (
            <div className="grid gap-2">
              <Label htmlFor="it-progress">{t("Progress (%)")}</Label>
              <Input
                id="it-progress"
                type="number"
                min={0}
                max={100}
                step={5}
                value={progress}
                onChange={(e) => setProgress(e.target.value)}
              />
            </div>
          ) : null}
          {def.value ? (
            <div className="grid gap-2">
              <Label htmlFor="it-value">{t("Current value")}</Label>
              <Input id="it-value" value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
          ) : null}
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!title.trim()}>
              {t("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ItemRow({
  item,
  def,
  onEdit,
}: {
  item: WorkspaceItem;
  def: CategoryDef;
  onEdit: () => void;
}) {
  const { t, tx, lang } = useI18n();
  const done = item.status === "done";
  const archived = item.status === "archived";
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 border-b border-hairline py-3.5 last:border-b-0">
      <Checkbox
        className="mt-0.5"
        aria-label={t("Mark “{title}” complete", { title: tx(item.title) })}
        checked={done}
        disabled={archived}
        onCheckedChange={(v) =>
          services.workspace.updateItem(item.id, { status: v ? "done" : "open" })
        }
      />
      <div className="min-w-0">
        <p
          className={cn(
            "text-sm font-medium leading-snug",
            (done || archived) && "text-muted-foreground",
            done && "line-through",
          )}
        >
          {tx(item.title)}
        </p>
        {item.detail && tx(item.detail) ? (
          <p className="mt-0.5 text-sm text-muted-foreground">{tx(item.detail)}</p>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {item.date ? (
            <span>
              {formatDate(item.date, lang, {
                weekday: "short",
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
            </span>
          ) : null}
          {item.value ? (
            <span className="font-display text-base text-foreground">{item.value}</span>
          ) : null}
        </div>
        {def.progress && item.progress !== undefined ? (
          <div className="mt-2 grid max-w-xs grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <ProgressBar value={item.progress} label={tx(item.title)} />
            <span className="text-xs text-muted-foreground">{item.progress}%</span>
          </div>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("Actions for “{title}”", { title: tx(item.title) })}
          >
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onSelect={onEdit} className="min-h-10 gap-2.5">
            <Pencil className="size-4" aria-hidden />
            {t("Edit")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => services.workspace.moveItem(item.id, -1)}
            className="min-h-10 gap-2.5"
          >
            <ArrowUp className="size-4" aria-hidden />
            {t("Move up")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => services.workspace.moveItem(item.id, 1)}
            className="min-h-10 gap-2.5"
          >
            <ArrowDown className="size-4" aria-hidden />
            {t("Move down")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              services.workspace.updateItem(item.id, { status: archived ? "open" : "archived" })
            }
            className="min-h-10 gap-2.5"
          >
            {archived ? (
              <ArchiveRestore className="size-4" aria-hidden />
            ) : (
              <Archive className="size-4" aria-hidden />
            )}
            {archived ? t("Restore") : t("Archive")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => services.workspace.removeItem(item.id)}
            className="min-h-10 gap-2.5 text-destructive"
          >
            <Trash2 className="size-4" aria-hidden />
            {t("Delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

/**
 * One board for every workspace: pick a category, then create, edit, complete,
 * archive, reorder and delete its items. Every category can be hidden.
 */
export function ItemBoard({
  scope,
  kind,
  categories,
}: {
  scope: Scope;
  kind: "personal" | "business";
  categories: CategoryDef[];
}) {
  const { t } = useI18n();
  const all = useApp((s) => s.items);
  const hidden = useApp((s) => s.hiddenCategories);
  const hiddenKey = (c: CategoryDef) => `${kind}:${c.key}`;
  const visible = categories.filter((c) => !hidden.includes(hiddenKey(c)));
  const [selected, setSelected] = useState(visible[0]?.key ?? "");
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<WorkspaceItem | null>(null);
  const [customizing, setCustomizing] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const def = visible.find((c) => c.key === selected) ?? visible[0];
  const items = all
    .filter((i) => i.scope === scope && i.category === def?.key)
    .sort((a, c) => a.order - c.order);
  const open = items.filter((i) => i.status === "open");
  const done = items.filter((i) => i.status === "done");
  const archived = items.filter((i) => i.status === "archived");

  return (
    <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="min-w-0">
        <nav
          aria-label={t("Categories")}
          className="no-scrollbar -mx-5 flex gap-1.5 overflow-x-auto px-5 lg:mx-0 lg:grid lg:gap-0.5 lg:px-0"
        >
          {visible.map((c) => {
            const count = all.filter(
              (i) => i.scope === scope && i.category === c.key && i.status === "open",
            ).length;
            return (
              <button
                key={c.key}
                type="button"
                aria-current={def?.key === c.key ? "true" : undefined}
                onClick={() => setSelected(c.key)}
                className={cn(
                  "grid min-h-11 shrink-0 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 text-left text-sm transition-colors",
                  def?.key === c.key
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="lg:truncate">{t(c.label)}</span>
                <span className="text-xs">{count || ""}</span>
              </button>
            );
          })}
        </nav>
        <Button variant="ghost" size="sm" className="mt-3" onClick={() => setCustomizing(true)}>
          <Settings2 aria-hidden />
          {t("Choose categories")}
        </Button>
      </div>

      <div className="min-w-0">
        {!def ? (
          <StateView
            kind="empty"
            title={t("Every category is hidden")}
            description={t("Turn on the ones you want to use.")}
            action={<Button onClick={() => setCustomizing(true)}>{t("Choose categories")}</Button>}
          />
        ) : (
          <>
            <h2 className="text-lg font-semibold">{t(def.label)}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t(def.description)}</p>
            <form
              className="mt-5 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim()) return;
                services.workspace.addItem({ scope, category: def.key, title: draft.trim() });
                setDraft("");
              }}
            >
              <Input
                aria-label={t("New item")}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t("Add to {category}…", { category: t(def.label).toLowerCase() })}
                className="h-11"
              />
              <Button type="submit" variant="secondary" disabled={!draft.trim()}>
                <Plus aria-hidden />
                {t("Add")}
              </Button>
            </form>

            {items.length === 0 ? (
              <StateView
                kind="empty"
                className="mt-6"
                title={t("Nothing here yet")}
                description={t(
                  "Add your first item above. This category is optional — hide it if you don't need it.",
                )}
              />
            ) : (
              <>
                <ul className="mt-4">
                  {open.map((i) => (
                    <ItemRow key={i.id} item={i} def={def} onEdit={() => setEditing(i)} />
                  ))}
                </ul>
                {done.length > 0 ? (
                  <>
                    <h3 className="eyebrow mt-8">{t("Completed")}</h3>
                    <ul className="mt-1">
                      {done.map((i) => (
                        <ItemRow key={i.id} item={i} def={def} onEdit={() => setEditing(i)} />
                      ))}
                    </ul>
                  </>
                ) : null}
                {archived.length > 0 ? (
                  <div className="mt-6">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-expanded={showArchived}
                      onClick={() => setShowArchived((v) => !v)}
                    >
                      {showArchived
                        ? t("Hide archived")
                        : t("Show archived ({n})", { n: archived.length })}
                    </Button>
                    {showArchived ? (
                      <ul className="mt-1">
                        {archived.map((i) => (
                          <ItemRow key={i.id} item={i} def={def} onEdit={() => setEditing(i)} />
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </>
        )}
      </div>

      {editing && def ? (
        <EditDialog item={editing} def={def} onClose={() => setEditing(null)} />
      ) : null}

      <Dialog open={customizing} onOpenChange={setCustomizing}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Choose categories")}</DialogTitle>
            <DialogDescription>
              {t("Every category is optional. Hiding one keeps its items; nothing is deleted.")}
            </DialogDescription>
          </DialogHeader>
          <ul className="grid">
            {categories.map((c) => (
              <li
                key={c.key}
                className="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline last:border-b-0"
              >
                {hidden.includes(hiddenKey(c)) ? (
                  <EyeOff className="size-4 text-muted-foreground" aria-hidden />
                ) : (
                  <span className="size-4" />
                )}
                <Label htmlFor={`cat-${c.key}`} className="text-sm">
                  {t(c.label)}
                </Label>
                <Switch
                  id={`cat-${c.key}`}
                  checked={!hidden.includes(hiddenKey(c))}
                  onCheckedChange={(v) => services.workspace.setCategoryHidden(hiddenKey(c), !v)}
                />
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
