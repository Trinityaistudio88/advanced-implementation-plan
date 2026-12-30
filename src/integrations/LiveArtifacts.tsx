import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  ARTIFACT_TYPES,
  artifactFileName,
  parseCsv,
  type ArtifactType,
  type ArtifactExpectation,
} from "@/domain/artifacts";
import {
  IMPORT_ACCEPT,
  importableArtifact,
  importArtifact,
  type ArtifactDraft,
} from "@/domain/artifact-import";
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
  artifact: {
    id: string;
    name: string;
    project: string;
    mime: ArtifactType;
    readOnly?: boolean;
    archived?: boolean;
  };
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
  const [conflict, setConflict] = useState(false);
  const [serverVersion, setServerVersion] = useState<Opened | null>(null);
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
        if (error instanceof Error && error.message === "artifact_version_conflict") {
          setConflict(true);
          setServerVersion(null);
          setMessage(t("Document changed or name is already in use. Your draft is safe."));
        } else
          setMessage(t("Not done: {code}", { code: error instanceof Error ? error.message : "" }));
      }
      setBusy(false);
    },
    [t],
  );
  const load = async () =>
    setList((await callApi("artifacts?q=" + encodeURIComponent(query))).artifacts);
  const applyServerVersion = (found: Opened) => {
    setOpened(found);
    setConflict(false);
    setServerVersion(null);
    setMessage("");
    const { name, project, mime } = found.artifact;
    setForm({ name, project, mime, content: found.versions[0]?.content ?? "" });
  };
  const open = (id: string) =>
    void run(async () => applyServerVersion(await callApi("artifacts/" + id)));
  const matchesOpened =
    !!opened && form.name.trim().toLowerCase() === opened.artifact.name.trim().toLowerCase();
  const dirty = opened
    ? form.name !== opened.artifact.name ||
      form.project !== opened.artifact.project ||
      form.mime !== opened.artifact.mime ||
      form.content !== (opened.versions[0]?.content ?? "")
    : !!(form.name || form.content || form.project);
  const expectation: ArtifactExpectation =
    opened && matchesOpened && !opened.artifact.readOnly && !opened.artifact.archived
      ? { id: opened.artifact.id, version: opened.versions[0]?.version ?? 0 }
      : { id: null, version: 0 };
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
      <fieldset disabled={busy} className="mt-2 grid gap-2">
        {message && <p role="status">{message}</p>}
        {dirty && <p className="text-xs text-muted-foreground">{t("Unsaved document draft")}</p>}
        {conflict && (
          <section className="grid gap-2 rounded-lg border border-primary/50 p-3">
            <p className="font-medium">{t("Resolve document conflict")}</p>
            <p>
              {t(
                "Download your draft, change its name to save a copy, or review the current server version before saving again.",
              )}
            </p>
            {matchesOpened && opened && !opened.artifact.readOnly && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void run(async () =>
                    setServerVersion(await callApi("artifacts/" + opened.artifact.id)),
                  )
                }
              >
                {t("Review current server version")}
              </Button>
            )}
            {serverVersion && (
              <div className="grid gap-2">
                <p>
                  {serverVersion.artifact.archived
                    ? t("This document was archived.")
                    : t("version {n}", { n: serverVersion.versions[0]?.version ?? 0 })}
                </p>
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded border p-2 text-xs">
                  {serverVersion.versions[0]?.content}
                </pre>
                {!serverVersion.artifact.archived && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => applyServerVersion(serverVersion)}
                    >
                      {t("Replace draft with server version")}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setOpened(serverVersion);
                        setConflict(false);
                        setServerVersion(null);
                        setMessage("");
                      }}
                    >
                      {t("Keep my draft as a new version")}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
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
              <button
                type="button"
                className="underline"
                onClick={() => {
                  if (
                    (!dirty && !conflict) ||
                    window.confirm(t("Replace the current unsaved draft?"))
                  )
                    open(a.id);
                }}
              >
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
              "Choose a Word or Excel file up to 2 MB, or a UTF-8 Markdown, text, CSV or JSON file up to 100 KB. It stays on your device until you save. Pictures and styling are not imported.",
            )}
          </p>
          <input
            id="artifact-import"
            type="file"
            accept={IMPORT_ACCEPT}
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
                .catch((error: unknown) => {
                  if (sequence !== importSequence.current) return;
                  setMessage(
                    error instanceof Error && error.message === "too_large"
                      ? t("This file holds more than one document can. Split it and try again.")
                      : t("The file could not be read."),
                  );
                });
            }}
          />
          {imported && (
            <div className="grid gap-2">
              <p>
                {imported.name} · {imported.content.length.toLocaleString()} {t("characters")}
              </p>
              {imported.onlySheet && (
                <p role="status">
                  {t("Only the sheet “{name}” was imported.", { name: imported.onlySheet })}
                </p>
              )}
              <pre
                className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border p-2 text-xs"
                tabIndex={0}
              >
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
                    setConflict(false);
                    setServerVersion(null);
                    const { onlySheet: _, ...draft } = imported;
                    setForm(draft);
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
          onChange={(e) => {
            setForm({ ...form, name: e.target.value });
            setConflict(false);
            setServerVersion(null);
            setMessage("");
          }}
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
              conflict ||
              !form.name.trim() ||
              !form.content ||
              preview.status === "invalid" ||
              ((opened?.artifact.readOnly || opened?.artifact.archived) && matchesOpened)
            }
            onClick={() =>
              void run(async () => {
                const saved = await callApi("artifacts", { ...form, expected: expectation });
                applyServerVersion(await callApi("artifacts/" + saved.id));
                await load();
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
              if ((dirty || conflict) && !window.confirm(t("Replace the current unsaved draft?")))
                return;
              setOpened(null);
              setConflict(false);
              setServerVersion(null);
              setForm(blank);
            }}
          >
            {t("New document")}
          </Button>
          {opened && !opened.artifact.readOnly && !opened.artifact.archived && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || conflict || dirty}
              onClick={() =>
                void run(async () => {
                  await callApi(`artifacts/${opened.artifact.id}/archive`, {
                    expected: { id: opened.artifact.id, version: opened.versions[0]?.version ?? 0 },
                  });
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
      </fieldset>
    </details>
  );
}
