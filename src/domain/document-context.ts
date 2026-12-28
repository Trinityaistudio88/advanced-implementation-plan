export const DOCUMENT_CHARACTER_LIMIT = 8000;
export const DOCUMENT_BYTE_LIMIT = 24000;

/** Attachments are plain text only; no code execution, URLs, archives or binary parsing. */
export function validDocumentContext(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= DOCUMENT_CHARACTER_LIMIT &&
    !Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 && code !== 9 && code !== 10 && code !== 13;
    })
  );
}

export function acceptsTextFile(name: string, size: number) {
  return /\.(txt|md|csv|json)$/i.test(name) && size > 0 && size <= DOCUMENT_BYTE_LIMIT;
}
