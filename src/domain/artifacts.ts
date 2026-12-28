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
