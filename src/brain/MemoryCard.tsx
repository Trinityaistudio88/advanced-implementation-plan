import { useEffect, useState } from "react";
import { Archive, ArchiveRestore, Check, Info, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ConfidenceTag, Pill } from "@/design-system/ui";
import { memoryOrigin, ORIGIN_LABEL } from "@/domain/memory";
import { PERSONAL_SCOPE, type MemoryRecord } from "@/domain/types";
import { formatDate, useI18n } from "@/i18n";
import { services } from "@/services";
import { useApp } from "@/store/store";

/** One memory, with everything the customer needs to judge and control it. */
export function MemoryCard({
  memory,
  onDetails,
}: {
  memory: MemoryRecord;
  onDetails?: (id: string) => void;
}) {
  const { t, tx, lang } = useI18n();
  const businesses = useApp((s) => s.businesses);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const confirmed = memory.status === "confirmed";
  const [now, setNow] = useState(0);
  useEffect(() => setNow(Date.now()), []);
  // Before the browser clock is known, a fact is shown as it was stored, never as outdated.
  const origin = now ? memoryOrigin(memory, now) : memory.provenance;
  const scopeLabel =
    memory.scope === PERSONAL_SCOPE
      ? t("Personal")
      : (businesses.find((b) => b.id === memory.scope)?.name ?? t("Business"));

  return (
    <article className="surface p-5" aria-label={tx(memory.content)}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Pill tone={origin === "inferred" || origin === "outdated" ? "warning" : "success"}>
          {t(ORIGIN_LABEL[origin])}
        </Pill>
        <Pill>{scopeLabel}</Pill>
        {memory.sensitive ? <Pill tone="primary">{t("Sensitive")}</Pill> : null}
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
          <Textarea
            autoFocus
            aria-label={t("Edit memory")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
          />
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
          <dd className="text-foreground/80">
            {formatDate(memory.updatedAt, lang, {
              year: "numeric",
              month: "short",
              day: "numeric",
            })}
          </dd>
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
          {onDetails ? (
            <Button size="sm" variant="ghost" onClick={() => onDetails(memory.id)}>
              <Info aria-hidden />
              {t("Details")}
            </Button>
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
            {t("Correct")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => services.memory.archive(memory.id, !memory.archived)}
          >
            {memory.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {memory.archived ? t("Restore") : t("Archive")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => services.memory.remove(memory.id)}>
            <Trash2 aria-hidden />
            {t("Forget")}
          </Button>
        </div>
      ) : null}
    </article>
  );
}
