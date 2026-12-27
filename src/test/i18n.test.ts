import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { es } from "@/i18n/es";
import { translate } from "@/i18n";
import { BUSINESS_CATEGORIES, PERSONAL_CATEGORIES } from "@/workspaces/categories";
import { PRIMARY_NAV, SECONDARY_NAV } from "@/navigation/nav";
import { PULSE_LABELS } from "@/pulse/states";
import { CATEGORY_META } from "@/brain/meta";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "test" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("Spanish", () => {
  it("has a translation for every interface string passed to t()", () => {
    const missing = new Set<string>();
    for (const file of sourceFiles(join(process.cwd(), "src"))) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) {
        const key = JSON.parse(`"${match[1] ?? ""}"`) as string;
        if (!(key in es)) missing.add(key);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it("translates navigation, categories and assistant states", () => {
    const labels = [
      ...PRIMARY_NAV.map((n) => n.label),
      ...SECONDARY_NAV.flatMap((g) => [g.group, ...g.items.map((n) => n.label)]),
      ...[...PERSONAL_CATEGORIES, ...BUSINESS_CATEGORIES].flatMap((c) => [c.label, c.description]),
      ...Object.values(PULSE_LABELS),
      ...Object.values(CATEGORY_META).flatMap((m) => [m.label, m.description]),
    ];
    expect(labels.filter((l) => !(l in es))).toEqual([]);
  });

  it("keeps placeholders and falls back to English only for unknown text", () => {
    expect(translate("es", "Step {n} of {total}", { n: 2, total: 8 })).toBe("Paso 2 de 8");
    expect(translate("en", "Today")).toBe("Today");
    expect(translate("es", "Today")).toBe("Hoy");
  });
});
