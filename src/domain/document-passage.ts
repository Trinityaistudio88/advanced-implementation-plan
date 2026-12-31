/** Version-bound excerpts, always bounded and selected explicitly by the owner. */
export const PASSAGE_SIZE = 1600;
export const PASSAGE_STRIDE = 1200;
export type PassageRef = { artifactId: string; version: number; start: number; consent: true };
export type DocumentPassage = {
  id: string;
  name: string;
  project: string;
  version: number;
  start: number;
  excerpt: string;
  match: "literal" | "keyword" | "concept" | "partial";
};
export function validPassageRef(value: unknown): value is PassageRef {
  if (!value || typeof value !== "object") return false;
  const r = value as Partial<PassageRef>;
  return (
    typeof r.artifactId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r.artifactId) &&
    typeof r.version === "number" &&
    Number.isSafeInteger(r.version) &&
    r.version >= 1 &&
    r.version <= 100 &&
    typeof r.start === "number" &&
    Number.isSafeInteger(r.start) &&
    r.start >= 1 &&
    r.start <= 100000 &&
    (r.start - 1) % PASSAGE_STRIDE === 0 &&
    r.consent === true
  );
}
