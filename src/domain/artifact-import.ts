import { ARTIFACT_LIMITS, type ArtifactType } from "./artifacts";
import { inspectInteractiveArtifact } from "./interactive-artifact";
import { fromDocx, fromXlsx, OFFICE_BYTE_LIMIT } from "./office-import";

export const IMPORT_FORMATS = {
  md: "text/markdown",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
} as const satisfies Record<string, ArtifactType>;
export const IMPORT_BYTE_LIMIT = 100_000;
const OFFICE_FORMATS = { docx: "text/markdown", xlsx: "text/csv" } as const;
export const IMPORT_ACCEPT = [...Object.keys(IMPORT_FORMATS), ...Object.keys(OFFICE_FORMATS)]
  .map((extension) => "." + extension)
  .join(",");
export interface ArtifactDraft {
  name: string;
  project: string;
  content: string;
  mime: ArtifactType;
  /** Set when a workbook had more sheets than the one that was read. */
  onlySheet?: string;
}

const isOffice = (extension: string): extension is keyof typeof OFFICE_FORMATS =>
  Object.hasOwn(OFFICE_FORMATS, extension);
const extensionOf = (name: string) =>
  name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";

export function importableArtifact(name: string, size: number) {
  const extension = extensionOf(name);
  const limit = isOffice(extension)
    ? OFFICE_BYTE_LIMIT
    : Object.hasOwn(IMPORT_FORMATS, extension)
      ? IMPORT_BYTE_LIMIT
      : 0;
  return Number.isSafeInteger(size) && size > 0 && size <= limit;
}

function checked(name: string, mime: ArtifactType, content: string): ArtifactDraft {
  const title = name.slice(0, name.lastIndexOf(".")).trim().slice(0, ARTIFACT_LIMITS.name);
  if (content.length > ARTIFACT_LIMITS.content) throw new Error("too_large");
  if (
    !title ||
    !content.trim() ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(content)
  )
    throw new Error("invalid_file");
  return { name: title, project: "", mime, content };
}

/** Parse only bounded files. No script execution or network activity. */
export function importArtifact(name: string, bytes: Uint8Array): ArtifactDraft {
  if (!importableArtifact(name, bytes.byteLength)) throw new Error("invalid_file");
  const extension = extensionOf(name);
  if (extension === "docx") return checked(name, OFFICE_FORMATS.docx, fromDocx(bytes));
  if (extension === "xlsx") {
    const book = fromXlsx(bytes);
    const draft = checked(name, OFFICE_FORMATS.xlsx, book.csv);
    return book.sheets > 1 ? { ...draft, onlySheet: book.sheet } : draft;
  }
  const mime = IMPORT_FORMATS[extension as keyof typeof IMPORT_FORMATS];
  const draft = checked(name, mime, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (mime === "application/json") {
    JSON.parse(draft.content);
    if (inspectInteractiveArtifact(draft.content).status === "invalid")
      throw new Error("invalid_interactive_artifact");
  }
  return draft;
}
