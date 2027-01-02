import { describe, expect, it } from "vitest";
import { isCommandCenterShortcut, isCommandDestinationVisible } from "@/domain/command-center";

const event = {
  key: "k",
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  repeat: false,
  isComposing: false,
  defaultPrevented: false,
};

describe("command center", () => {
  it("supports Windows/Linux and macOS shortcuts without capturing ordinary typing", () => {
    expect(isCommandCenterShortcut({ ...event, ctrlKey: true })).toBe(true);
    expect(isCommandCenterShortcut({ ...event, key: "K", metaKey: true })).toBe(true);
    expect(isCommandCenterShortcut(event)).toBe(false);
    for (const flag of ["shiftKey", "altKey", "repeat", "isComposing", "defaultPrevented"] as const)
      expect(isCommandCenterShortcut({ ...event, ctrlKey: true, [flag]: true })).toBe(false);
    expect(isCommandCenterShortcut({ ...event, key: "j", ctrlKey: true })).toBe(false);
  });
  it("preserves the live navigation's demo-only route exclusion", () => {
    expect(isCommandDestinationVisible("/plans", true)).toBe(false);
    expect(isCommandDestinationVisible("/plans", false)).toBe(true);
    expect(isCommandDestinationVisible("/license", true)).toBe(true);
  });
});
