import { useState } from "react";
import {
  calculate,
  previewDraft,
  tableRows,
  type InteractiveArtifact,
} from "@/domain/interactive-artifact";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

export function InteractiveArtifactPreview({
  artifact,
  onApply,
}: {
  artifact: InteractiveArtifact;
  onApply?: (content: string) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<number | null>(null);
  const [descending, setDescending] = useState(false);
  const [checks, setChecks] = useState(
    artifact.kind === "checklist" ? artifact.items.map((i) => i.checked) : [],
  );
  const [values, setValues] = useState(
    artifact.kind === "calculator" ? artifact.inputs.map((i) => String(i.value)) : [],
  );
  const value =
    artifact.kind === "calculator"
      ? calculate(
          artifact.operation,
          values.map((v) => (v.trim() ? Number(v) : NaN)),
        )
      : null;
  const draft = previewDraft(artifact, checks, values);
  return (
    <section
      className="rounded-lg border bg-background p-3 grid gap-3"
      aria-label={t("Interactive preview")}
    >
      <h3 className="font-semibold break-words">{artifact.title}</h3>
      <p className="text-xs text-muted-foreground">
        {t("Preview interactions do not change the saved document.")}
      </p>
      {artifact.kind === "table" && (
        <>
          <input
            className="rounded-md border bg-background p-2"
            type="search"
            aria-label={t("Filter rows")}
            placeholder={t("Filter rows")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {artifact.columns.map((column, i) => (
                    <th
                      scope="col"
                      key={i}
                      aria-sort={sort === i ? (descending ? "descending" : "ascending") : "none"}
                      className="border-b p-2"
                    >
                      <button
                        type="button"
                        className="underline"
                        onClick={() => {
                          setDescending(sort === i ? !descending : false);
                          setSort(i);
                        }}
                      >
                        {column}
                        {sort === i ? (descending ? " ↓" : " ↑") : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableRows(artifact, query, sort, descending).map((row, i) => (
                  <tr key={i} className="border-b">
                    {row.map((v, j) => (
                      <td key={j} className="p-2 break-words">
                        {String(v ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p role="status" className="text-xs">
            {t("{n} matching rows", { n: tableRows(artifact, query, sort, descending).length })}
          </p>
        </>
      )}
      {artifact.kind === "checklist" && (
        <>
          <progress
            className="w-full"
            max={checks.length}
            value={checks.filter(Boolean).length}
            aria-label={t("Checklist progress")}
          />
          <p role="status">
            {t("{done} of {total} complete", {
              done: checks.filter(Boolean).length,
              total: checks.length,
            })}
          </p>
          {artifact.items.map((item, i) => (
            <label key={i} className="flex gap-2 items-start">
              <input
                type="checkbox"
                checked={checks[i] ?? false}
                onChange={(e) =>
                  setChecks((old) => old.map((v, j) => (j === i ? e.target.checked : v)))
                }
              />
              <span className="break-words">{item.label}</span>
            </label>
          ))}
        </>
      )}
      {artifact.kind === "calculator" && (
        <>
          <p>
            {artifact.operation === "sum"
              ? t("Sum")
              : artifact.operation === "product"
                ? t("Product")
                : artifact.operation === "difference"
                  ? t("Difference")
                  : t("Ratio")}
          </p>
          {artifact.inputs.map((item, i) => (
            <label key={i} className="grid gap-1">
              {item.label}
              <input
                type="number"
                step="any"
                min={-1e9}
                max={1e9}
                className="rounded-md border p-2 bg-background"
                value={values[i] ?? ""}
                onChange={(e) =>
                  setValues((old) => old.map((v, j) => (j === i ? e.target.value : v)))
                }
              />
            </label>
          ))}
          <output className="rounded-md bg-muted p-3 text-lg font-semibold" aria-live="polite">
            {value === null
              ? t("Result unavailable")
              : new Intl.NumberFormat(undefined, { maximumSignificantDigits: 12 }).format(value)}
          </output>
        </>
      )}
      {onApply && artifact.kind !== "table" && (
        <Button
          variant="outline"
          size="sm"
          disabled={!draft}
          onClick={() => draft && onApply(draft)}
        >
          {t("Apply changes to document draft")}
        </Button>
      )}
    </section>
  );
}
