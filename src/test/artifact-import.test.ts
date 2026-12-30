import { describe, expect, it } from "vitest";
import { importArtifact, importableArtifact, IMPORT_BYTE_LIMIT } from "@/domain/artifact-import";

const bytes = (value: string) => new TextEncoder().encode(value);

describe("document import", () => {
  it("preserves text and selects a supported MIME by case-insensitive extension", () => {
    expect(importArtifact("Mi informe.MD", bytes("# Hola\n✓"))).toEqual({
      name: "Mi informe",
      project: "",
      mime: "text/markdown",
      content: "# Hola\n✓",
    });
    expect(importArtifact("data.csv", bytes("Name,Amount\nA,2")).mime).toBe("text/csv");
  });
  it("rejects unsupported and oversized files before reading", () => {
    for (const name of ["data.exe", "data.docx", "data.html", "txt"])
      expect(importableArtifact(name, 10)).toBe(false);
    expect(importableArtifact("notes.txt", IMPORT_BYTE_LIMIT + 1)).toBe(false);
    expect(importableArtifact("notes.txt", 0)).toBe(false);
  });
  it("rejects binary or invalid UTF-8 instead of silently corrupting it", () => {
    expect(() => importArtifact("invalid.txt", new Uint8Array([0xff, 0xfe]))).toThrow();
    expect(() => importArtifact("invalid.txt", bytes("hello\u0000world"))).toThrow();
    expect(() => importArtifact("invalid.txt", bytes("   "))).toThrow();
  });
  it("checks JSON syntax and keeps ordinary JSON as data", () => {
    expect(() => importArtifact("broken.json", bytes("{"))).toThrow();
    expect(importArtifact("data.json", bytes('{"a":1}')).content).toBe('{"a":1}');
  });
});
