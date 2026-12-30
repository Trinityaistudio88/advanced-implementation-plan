import { describe, expect, it } from "vitest";
import { conceptSearch, searchTokens } from "@/domain/knowledge-search";
import { curatedCatalog } from "@/domain/workflow/catalog";
import { parsePlugin } from "@/domain/workflow/plugin";

describe("bounded bilingual retrieval", () => {
  it("normalizes accents and expands multiple bilingual concepts", () => {
    expect(searchTokens("Busca mi FACTURACIÓN y reunión")).toEqual(["facturacion", "reunion"]);
    expect(conceptSearch("invoice customer").expanded).toContain("factura");
    expect(conceptSearch("invoice customer").expanded).toContain("cliente");
    expect(conceptSearch("invoice customer").expanded).toContain(" & ");
  });
  it("does not accept user-provided tsquery operators and bounds terms", () => {
    expect(conceptSearch("invoice' | !customer:*").direct).toBe("invoice & customer");
    expect(searchTokens("one two three four five six seven eight nine ten")).toHaveLength(8);
    expect(conceptSearch("的").direct).toBe("zztrinitemptyquery");
  });
});

describe("curated starter kits", () => {
  it("contains distinct validated, declarative packages with no external tool permissions", () => {
    const kits = curatedCatalog();
    expect(kits).toHaveLength(5);
    expect(new Set(kits.map((k) => k.key)).size).toBe(kits.length);
    for (const kit of kits) {
      expect(kit.permissions).toEqual([]);
      expect(kit.signature).toBeUndefined();
      expect(parsePlugin(kit).ok).toBe(true);
      const definition = (
        kit.skills[0] as { definition: { trigger: { type: string }; nodes: { type: string }[] } }
      ).definition;
      expect(definition.trigger.type).toBe("manual");
      expect(definition.nodes.some((n) => n.type === "approval")).toBe(true);
      expect(
        definition.nodes.some((n) => ["action", "code", "workflow", "agent"].includes(n.type)),
      ).toBe(false);
    }
  });
});
