import { describe, expect, it } from "vitest";
import { acceptsTextFile, validDocumentContext } from "./document-context";

describe("bounded document context", () => {
  it("accepts plain-text files and rejects binary types and oversized files", () => {
    expect(acceptsTextFile("notes.md", 100)).toBe(true);
    expect(acceptsTextFile("report.csv", 24000)).toBe(true);
    expect(acceptsTextFile("file.pdf", 100)).toBe(false);
    expect(acceptsTextFile("notes.txt.exe", 100)).toBe(false);
    expect(acceptsTextFile("data.json", 24001)).toBe(false);
    expect(acceptsTextFile("empty.txt", 0)).toBe(false);
  });
  it("enforces the server-side text limit and rejects control characters", () => {
    expect(validDocumentContext("hello\nworld\t")).toBe(true);
    expect(validDocumentContext("")).toBe(true);
    expect(validDocumentContext("a".repeat(8000))).toBe(true);
    expect(validDocumentContext("a".repeat(8001))).toBe(false);
    expect(validDocumentContext("binary\u0000")).toBe(false);
    expect(validDocumentContext({ text: "not a string" })).toBe(false);
  });
});
