import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ARTIFACT_TYPES, artifactFileName, parseCsv, type ArtifactType } from "@/domain/artifacts";
import { importableArtifact, importArtifact, type ArtifactDraft } from "@/domain/artifact-import";
import { useI18n } from "@/i18n";
import { callApi } from "./api";
import { inspectInteractiveArtifact, INTERACTIVE_FORMAT } from "@/domain/interactive-artifact";
import { InteractiveArtifactPreview } from "./InteractiveArtifactPreview";
import { DocumentPreview } from "./DocumentPreview";

interface Listed {
  id: string;
  name: string;
  project: string;
  version: number;
  read_only: boolean;
}
interface Opened {
  artifact: { id: string; name: string; project: string; mime: ArtifactType; readOnly?: boolean };
  versions: { version: number; content: string; source: string; created_at: string }[];
}
const field = "rounded-md border bg-background p-2 text-sm";
const blank = { name: "", project: "", content: "", mime: "text/markdown" as ArtifactType };

export function LiveArtifacts() {
  const { t } = useI18n();
  const [list, setList] = useState<Listed[] | null>(null);
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [form, setForm] = useState(blank);
  const [imported, setImported] = useState<ArtifactDraft | null>(null);
  const importSequence = useRef(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const preview = useMemo(
    () =>
      form.mime === "application/json"
        ? inspectInteractiveArtifact(form.content)
        : { status: "not_interactive" as const },
    [form.mime, form.content],
  );

  const run = useCallback(
    async (work: () => Promise<unknown>) => {
      setBusy(true);
      setMessage("");
      try {
        await work();
      } catch (error) {
        setMessage(t("Not done: {code}", { code: error instanceof Error ? error.message : "" }));
      }
      setBusy(false);
    },
    [t],
  );
  const load = async () =>
    setList((await callApi("artifacts?q=" + encodeURIComponent(query))).artifacts);
  const open = (id: string) =>
    void run(async () => {
      const found: Opened = await callApi("artifacts/" + id);
      setOpened(found);
      const { name, project, mime } = found.artifact;
      setForm({ name, project, mime, content: found.versions[0]?.content ?? "" });
    });
  const save = (data: BlobPart, type: string, fileName: string) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([data], { type }));
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const download = () => save(form.content, form.mime, artifactFileName(form.name, form.mime));
  const exportAs = form.mime === "text/csv" ? "xlsx" : form.mime === "text/html" ? null : "docx";
  const downloadOffice = (kind: "docx" | "xlsx" | "pptx") =>
    void run(async () => {
      // Loaded on demand: most visits never export.
      const { OFFICE_TYPES, toDocx, toPptx, toXlsx } = await import("@/domain/office");
      const data =
        kind === "xlsx"
          ? toXlsx(parseCsv(form.content))
          : kind === "pptx"
            ? toPptx(form.content)
            : toDocx(form.content, form.mime !== "text/markdown");
      save(
        data as Uint8Array<ArrayBuffer>,
        OFFICE_TYPES[kind],
        artifactFileName(form.name, form.mime).replace(/\.\w+$/, "." + kind),
      );
    });
  const share = () =>
    void run(async () => {
      // The device's own share sheet; nothing is published on a public address.
      const file = new File([form.content], artifactFileName(form.name, form.mime), {
        type: form.mime,
      });
      if (!navigator.canShare?.({ files: [file] })) return download();
      await navigator.share({ files: [file] }).catch(() => undefined);
    });

  return (
    <details
      className="rounded-md border p-3 text-sm"
      onToggle={(e) => e.currentTarget.open && !list && void run(load)}
    >
      <summary className="cursor-pointer font-medium">{t("Documents")}</summary>
      <div className="mt-2 grid gap-2">
        {message && <p role="status">{message}</p>}
        <form
          className="flex gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void run(load);
          }}
        >
          <input
            className={field + " min-w-0 flex-1"}
            type="search"
            aria-label={t("Search documents")}
            placeholder={t("Search documents")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" disabled={busy}>
            {t("Search")}
          </Button>
        </form>
        <ul className="grid max-h-48 gap-1 overflow-y-auto" tabIndex={0}>
          {list?.map((a) => (
            <li key={a.id}>
              <button type="button" className="underline" onClick={() => open(a.id)}>
                {a.name}
              </button>{" "}
              · {t("version {n}", { n: a.version })}
              {a.project && ` · ${a.project}`}
            </li>
          ))}
          {list?.length === 0 && <li>{t("No documents yet.")}</li>}
        </ul>
        <section className="grid gap-2 rounded-lg border p-3">
          <label className="font-medium" htmlFor="artifact-import">
            {t("Import a document")}
          </label>
          <p className="text-xs text-muted-foreground">
            {t(
              "Choose a UTF-8 Markdown, text, CSV or JSON file up to 100 KB. It stays on your device until you save.",
            )}
          </p>
          <input
            id="artifact-import"
            type="file"
            accept=".md,.txt,.csv,.json"
            className={field}
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              const sequence = ++importSequence.current;
              setImported(null);
              setMessage("");
              if (!file) return;
              if (!importableArtifact(file.name, file.size)) {
                setMessage(t("Unsupported, empty or oversized document."));
                return;
              }
              void file
                .arrayBuffer()
                .then((bytes) => {
                  if (sequence !== importSequence.current) return;
                  setImported(importArtifact(file.name, new Uint8Array(bytes)));
                })
                .catch(() => {
                  if (sequence === importSequence.current)
                    setMessage(t("The file could not be read as valid UTF-8 text."));
                });
            }}
          />
          {imported && (
            <div className="grid gap-2">
              <p>
                {imported.name} · {imported.content.length.toLocaleString()} {t("characters")}
              </p>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border p-2 text-xs">
                {imported.content.slice(0, 1000)}
              </pre>
              <p className="text-xs text-muted-foreground">
                {t(
                  "This is a local preview. Using the file replaces the current draft, not a saved document.",
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    if (
                      (form.content || form.name) &&
                      !window.confirm(t("Replace the current unsaved draft?"))
                    )
                      return;
                    setOpened(null);
                    setForm(imported);
                    setImported(null);
                  }}
                >
                  {t("Use imported file")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    ++importSequence.current;
                    setImported(null);
                  }}
                >
                  {t("Cancel")}
                </Button>
              </div>
            </div>
          )}
        </section>
        <input
          className={field}
          aria-label={t("Document name")}
          placeholder={t("Document name")}
          maxLength={120}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <input
          className={field}
          aria-label={t("Project")}
          placeholder={t("Project")}
          maxLength={80}
          value={form.project}
          onChange={(e) => setForm({ ...form, project: e.target.value })}
        />
        <select
          className={field}
          aria-label={t("File type")}
          value={form.mime}
          onChange={(e) => setForm({ ...form, mime: e.target.value as ArtifactType })}
        >
          {Object.entries(ARTIFACT_TYPES).map(([mime, extension]) => (
            <option key={mime} value={mime}>
              .{extension}
            </option>
          ))}
        </select>
        <textarea
          className={field + " font-mono"}
          rows={8}
          aria-label={t("Document text")}
          value={form.content}
          onChange={(e) => setForm({ ...form, content: e.target.value })}
        />
        <DocumentPreview mime={form.mime} content={form.content} />
        {preview.status === "valid" && (
          <InteractiveArtifactPreview
            key={form.content}
            artifact={preview.artifact}
            onApply={(content) => setForm((current) => ({ ...current, content }))}
          />
        )}
        {preview.status === "invalid" && (
          <p role="alert">
            {t("Invalid interactive artifact. Check its structure before saving.")}
          </p>
        )}
        {!form.content && !opened && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setForm({
                ...form,
                mime: "application/json",
                content: JSON.stringify(
                  {
                    format: INTERACTIVE_FORMAT,
                    title: "Example",
                    kind: "table",
                    columns: ["Item", "Quantity"],
                    rows: [["Sample", 2]],
                  },
                  null,
                  2,
                ),
              })
            }
          >
            {t("Start with an interactive example")}
          </Button>
        )}
        {opened && opened.versions.length > 1 && (
          <select
            className={field}
            aria-label={t("Earlier versions")}
            value=""
            onChange={(e) => {
              const old = opened.versions.find((v) => v.version === Number(e.target.value));
              if (old) setForm({ ...form, content: old.content });
            }}
          >
            <option value="">{t("Earlier versions")}</option>
            {opened.versions.map((v) => (
              <option key={v.version} value={v.version}>
                {t("version {n}", { n: v.version })} · {new Date(v.created_at).toLocaleString()}
              </option>
            ))}
          </select>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={
              busy ||
              !form.name.trim() ||
              !form.content ||
              preview.status === "invalid" ||
              (opened?.artifact.readOnly && form.name === opened.artifact.name)
            }
            onClick={() =>
              void run(async () => {
                const saved = await callApi("artifacts", form);
                await load();
                open(saved.id);
              })
            }
          >
            {t("Save new version")}
          </Button>
          <Button size="sm" variant="outline" disabled={!form.content} onClick={download}>
            {t("Download")}
          </Button>
          {exportAs && form.mime !== "application/json" && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !form.content}
              onClick={() => downloadOffice(exportAs)}
            >
              {exportAs === "docx" ? t("Download as Word") : t("Download as Excel")}
            </Button>
          )}
          {form.mime === "text/markdown" && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !form.content}
              onClick={() => downloadOffice("pptx")}
            >
              {t("Download as slides")}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={!form.content} onClick={share}>
            {t("Share")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setOpened(null);
              setForm(blank);
            }}
          >
            {t("New document")}
          </Button>
          {opened && !opened.artifact.readOnly && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await callApi(`artifacts/${opened.artifact.id}/archive`, {});
                  setOpened(null);
                  setForm(blank);
                  await load();
                })
              }
            >
              {t("Archive")}
            </Button>
          )}
        </div>
      </div>
    </details>
  );
}
