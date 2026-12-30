import { ARTIFACT_LIMITS, type ArtifactType } from "./artifacts";
import { inspectInteractiveArtifact } from "./interactive-artifact";

export const IMPORT_FORMATS = {
  md: "text/markdown",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
} as const satisfies Record<string, ArtifactType>;
export const IMPORT_BYTE_LIMIT = 100_000;
export interface ArtifactDraft {
  name: string;
  project: string;
  content: string;
  mime: ArtifactType;
}

export function importableArtifact(name: string, size: number) {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return (
    Object.hasOwn(IMPORT_FORMATS, extension) &&
    name.includes(".") &&
    Number.isSafeInteger(size) &&
    size > 0 &&
    size <= IMPORT_BYTE_LIMIT
  );
}

/** Parse only bounded UTF-8 text. No decompression, script execution, or network activity. */
export function importArtifact(name: string, bytes: Uint8Array): ArtifactDraft {
  if (!importableArtifact(name, bytes.byteLength)) throw new Error("invalid_file");
  const dot = name.lastIndexOf(".");
  const extension = name.slice(dot + 1).toLowerCase() as keyof typeof IMPORT_FORMATS;
  const mime = IMPORT_FORMATS[extension];
  const title = name.slice(0, dot).trim().slice(0, ARTIFACT_LIMITS.name);
  const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (
    !title ||
    !content.trim() ||
    content.length > ARTIFACT_LIMITS.content ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(content)
  )
    throw new Error("invalid_file");
  if (mime === "application/json") {
    JSON.parse(content);
    if (inspectInteractiveArtifact(content).status === "invalid")
      throw new Error("invalid_interactive_artifact");
  }
  return { name: title, project: "", mime, content };
}
