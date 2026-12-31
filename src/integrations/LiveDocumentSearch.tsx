import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import type { DocumentPassage } from "@/domain/document-passage";
import { knowledgeService } from "@/services/live-knowledge";
export function LiveDocumentSearch({
  selected,
  onSelect,
  disabled,
}: {
  selected: DocumentPassage | null;
  onSelect: (value: DocumentPassage | null) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<DocumentPassage[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function search() {
    setBusy(true);
    setError(false);
    setResults(null);
    try {
      setResults((await knowledgeService.documents(q)).results);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-2 rounded-xl border p-3">
      <h3 className="font-medium">{t("Search workspace documents")}</h3>
      <p className="text-xs text-muted-foreground">
        {t(
          "Find exact passages in current workspace documents. Choose one to send with your next AI request.",
        )}
      </p>
      <div className="flex gap-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={t("Search workspace documents")}
          maxLength={100}
        />
        <Button
          disabled={disabled || busy || q.trim().length < 2}
          variant="outline"
          onClick={() => void search()}
        >
          {t("Search")}
        </Button>
      </div>
      {error && <p role="alert">{t("Document search unavailable")}</p>}
      {selected && (
        <div className="grid gap-1 rounded-md border p-2">
          <p className="text-sm">
            {t("Selected document passage")}: {selected.name} · v{selected.version} ·{" "}
            {t("Character")}: {selected.start}
          </p>
          <Button variant="outline" size="sm" disabled={disabled} onClick={() => onSelect(null)}>
            {t("Remove passage")}
          </Button>
        </div>
      )}
      {results && (
        <div className="grid gap-2">
          {!results.length && <p>{t("No matching document passages")}</p>}
          {results.map((r) => (
            <div
              key={r.id + ":" + r.version + ":" + r.start}
              className="grid gap-2 border rounded p-2"
            >
              <p className="font-medium text-sm">
                {r.name} · v{r.version} · {t("Character")}: {r.start}
              </p>
              {r.project && <p className="text-xs text-muted-foreground">{r.project}</p>}
              <p className="text-xs text-muted-foreground">
                {r.match === "literal"
                  ? t("Exact phrase")
                  : r.match === "keyword"
                    ? t("Keyword match")
                    : r.match === "concept"
                      ? t("Related concept")
                      : t("Partial concept match")}
              </p>
              <p className="whitespace-pre-wrap break-words max-h-48 overflow-y-auto text-sm">
                {r.excerpt}
              </p>
              <Button size="sm" variant="outline" disabled={disabled} onClick={() => onSelect(r)}>
                {t("Select document passage")}
              </Button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
