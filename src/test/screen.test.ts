import { describe, expect, it } from "vitest";
import { screenChanged } from "@/integrations/attachments";

describe("screen recording keeps only changes", () => {
  const screen = new Uint8ClampedArray(400).fill(100);
  it("ignores a cursor-sized change and notices a new screen", () => {
    const cursor = screen.slice();
    cursor.fill(255, 0, 4);
    expect(screenChanged(screen, cursor)).toBe(false);
    expect(screenChanged(screen, new Uint8ClampedArray(400).fill(200))).toBe(true);
  });
});
