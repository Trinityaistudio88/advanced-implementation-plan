/** Text documents only. HTML is stored and downloaded as text, never rendered in the app. */
export const ARTIFACT_TYPES = {
  "text/markdown": "md",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/json": "json",
  "text/html": "html",
} as const;
export type ArtifactType = keyof typeof ARTIFACT_TYPES;
export const ARTIFACT_LIMITS = {
  name: 120,
  project: 80,
  content: 100_000,
  versions: 100,
  count: 500,
};

export const isArtifactType = (v: unknown): v is ArtifactType =>
  typeof v === "string" && Object.hasOwn(ARTIFACT_TYPES, v);

export const artifactFileName = (name: string, mime: ArtifactType) =>
  `${
    name
      .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
      .replace(/ +/g, " ")
      .trim() || "document"
  }.${ARTIFACT_TYPES[mime]}`;

/** Comma-separated text to rows (RFC 4180: quoted cells may hold commas, quotes and new lines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || row[0]) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  endRow();
  return rows;
}
