import { describe, expect, it } from "vitest";
import {
  acceptsPdf,
  documentText,
  IMAGE_BASE64_LIMIT,
  rememberTurn,
  validHistory,
  validImage,
} from "./media";

const jpeg = { mediaType: "image/jpeg", data: "/9j/AAAA" };

describe("attached images", () => {
  it("accepts only real image data of a supported type and size", () => {
    expect(validImage(jpeg)).toBe(true);
    expect(validImage({ ...jpeg, mediaType: "image/png" })).toBe(false);
    expect(validImage({ ...jpeg, mediaType: "image/svg+xml" })).toBe(false);
    expect(validImage({ ...jpeg, mediaType: "toString" })).toBe(false);
    expect(validImage({ ...jpeg, data: "/9j/<script>" })).toBe(false);
    expect(validImage({ ...jpeg, data: "/9j/" + "A".repeat(IMAGE_BASE64_LIMIT) })).toBe(false);
    expect(validImage(null)).toBe(false);
  });
});

describe("PDF text", () => {
  it("strips control characters and reports what was left out", () => {
    expect(documentText(["a\u0000b", "c"], 2)).toEqual({ text: "ab\n\nc", truncated: false });
    expect(documentText(["a"], 40).truncated).toBe(true);
    expect(documentText(["a".repeat(9000)], 1).text).toHaveLength(8000);
    expect(acceptsPdf("Plan.PDF", 100)).toBe(true);
    expect(acceptsPdf("plan.exe", 100)).toBe(false);
  });
});

describe("conversation memory", () => {
  it("keeps only the latest turns, within limits", () => {
    let history = rememberTurn([], "q".repeat(7000), "a".repeat(3000));
    for (let i = 0; i < 6; i++) history = rememberTurn(history, "q" + i, "a" + i);
    expect(history.map((t) => t.question)).toEqual(["q2", "q3", "q4", "q5"]);
    expect(validHistory(history)).toBe(true);
    expect(validHistory([{ question: "q" }])).toBe(false);
    expect(validHistory([...history, ...history])).toBe(false);
  });
});
