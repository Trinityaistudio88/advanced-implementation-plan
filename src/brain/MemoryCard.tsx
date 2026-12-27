import { useState } from "react";
import { Archive, ArchiveRestore, Check, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ConfidenceTag, Pill } from "@/design-system/ui";
import { PERSONAL_SCOPE, type MemoryRecord } from "@/domain/types";
import { formatDate, useI18n } from "@/i18n";
import { services } from "@/services";
import { useApp } from "@/store/store";

/** One memory, with everything the customer needs to judge and control it. */
export function MemoryCard({ memory }: { memory: MemoryRecord }) {
  const { t, tx, lang } = useI18n();
  const businesses = useApp((s) => s.businesses);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const confirmed = memory.status === "confirmed";
  const scopeLabel = memory.scope === PERSONAL_SCOPE ? t("Personal") : (businesses.find((b) => b.id === memory.scope)?.name ?? t("Business"));

  return (
    <article className="surface p-5" aria-label={tx(memory.content)}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Pill tone={confirmed ? "success" : "warning"}>{confirmed ? t("Confirmed fact") : t("Inferred — not confirmed")}</Pill>
        <Pill>{scopeLabel}</Pill>
        {memory.archived ? <Pill>{t("Archived")}</Pill> : null}
      </div>
      {editing ? (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.trim()) return;
            services.memory.edit(memory.id, draft.trim());
            setEditing(false);
          }}
        >
          <Textarea autoFocus aria-label={t("Edit memory")} value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!draft.trim()}>
              {t("Save")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t("Cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-[0.9375rem] leading-relaxed">{tx(memory.content)}</p>
      )}
      <dl className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
        <div className="flex gap-1.5">
          <dt>{t("Source")}:</dt>
          <dd className="text-foreground/80">{tx(memory.source)}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>{t("Last updated")}:</dt>
          <dd className="text-foreground/80">{formatDate(memory.updatedAt, lang, { year: "numeric", month: "short", day: "numeric" })}</dd>
        </div>
        <ConfidenceTag value={memory.confidence} />
      </dl>
      {!editing ? (
        <div className="-ml-2 mt-3 flex flex-wrap gap-1">
          {!confirmed ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => services.memory.confirm(memory.id)}>
                <Check aria-hidden />
                {t("Confirm")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => services.memory.reject(memory.id)}>
                <X aria-hidden />
                {t("Reject")}
              </Button>
            </>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDraft(tx(memory.content));
              setEditing(true);
            }}
          >
            <Pencil aria-hidden />
            {t("Edit")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => services.memory.archive(memory.id, !memory.archived)}>
            {memory.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {memory.archived ? t("Restore") : t("Archive")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => services.memory.remove(memory.id)}>
            <Trash2 aria-hidden />
            {t("Delete")}
          </Button>
        </div>
      ) : null}
    </article>
  );
}
