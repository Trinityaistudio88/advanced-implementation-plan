import { DOCUMENT_CHARACTER_LIMIT } from "./document-context";

/** Base64 characters. Requests are capped at 256 KiB at the proxy and the backend. */
export const IMAGE_BASE64_LIMIT = 200_000;
export const PDF_BYTE_LIMIT = 10_000_000;
export const PDF_PAGE_LIMIT = 30;
export const HISTORY_TURNS = 4;

export interface ImageInput {
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  data: string;
}
export interface Turn {
  question: string;
  answer: string;
}

// The declared type must match the file's own first bytes.
const SIGNATURES: Record<ImageInput["mediaType"], string> = {
  "image/jpeg": "/9j/",
  "image/png": "iVBORw0KGgo",
  "image/webp": "UklGR",
};

export function validImage(value: unknown): value is ImageInput {
  const { mediaType, data } = (value ?? {}) as Partial<ImageInput>;
  return (
    typeof mediaType === "string" &&
    typeof data === "string" &&
    Object.hasOwn(SIGNATURES, mediaType) &&
    data.startsWith(SIGNATURES[mediaType]) &&
    data.length <= IMAGE_BASE64_LIMIT &&
    data.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(data)
  );
}

export function validHistory(value: unknown): value is Turn[] {
  return (
    Array.isArray(value) &&
    value.length <= HISTORY_TURNS &&
    value.every(
      (turn) =>
        typeof turn?.question === "string" &&
        typeof turn?.answer === "string" &&
        turn.question.length <= 6000 &&
        turn.answer.length <= 2000,
    )
  );
}

export function rememberTurn(history: Turn[], question: string, answer: string): Turn[] {
  const turn = { question: question.slice(0, 6000), answer: answer.slice(0, 2000) };
  return [...history, turn].slice(-HISTORY_TURNS);
}

export function acceptsPdf(name: string, size: number) {
  return /\.pdf$/i.test(name) && size > 0 && size <= PDF_BYTE_LIMIT;
}

/** Joins page texts into the plain-text attachment, saying whether anything was left out. */
export function documentText(pages: string[], totalPages: number) {
  const clean = Array.from(pages.join("\n\n"))
    .filter((c) => c.charCodeAt(0) >= 32 || c === "\n" || c === "\t")
    .join("")
    .trim();
  return {
    text: clean.slice(0, DOCUMENT_CHARACTER_LIMIT),
    truncated: clean.length > DOCUMENT_CHARACTER_LIMIT || totalPages > pages.length,
  };
}
