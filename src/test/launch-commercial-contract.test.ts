import { describe, expect, it } from "vitest";
import {
  LAUNCH_CATALOG,
  LAUNCH_VERSION,
  auditTestMappings,
  type TestPriceMapping,
} from "@/domain/launch-commercial-contract";
const fixture = (): TestPriceMapping[] =>
  LAUNCH_CATALOG.map((p, i) => ({
    ...p,
    version: LAUNCH_VERSION,
    productId: "product_" + i,
    priceId: "price_" + i,
    livemode: false,
  }));
describe("JARVIS approved monthly commissioning contract", () => {
  it("uses owner-approved amounts and separate subscription/credit SKUs", () => {
    expect(LAUNCH_CATALOG.map((p) => p.amountMinor)).toEqual([1900, 4900, 9900, 6900]);
    expect(LAUNCH_CATALOG.map((p) => p.billing)).toEqual([
      "monthly",
      "monthly",
      "monthly",
      "one_time",
    ]);
    expect(new Set(LAUNCH_CATALOG.map((p) => p.sku)).size).toBe(4);
  });
  it("matches test metadata without enabling checkout", () => {
    expect(auditTestMappings(fixture())).toMatchObject({
      metadataMatches: true,
      commercialReady: false,
      checkoutEnabled: false,
    });
  });
  it("rejects wrong price, mode, billing, currency, version, missing or duplicated mappings", () => {
    const rows = fixture();
    for (const patch of [
      { amountMinor: 1901 },
      { livemode: true },
      { billing: "one_time" },
      { currency: "EUR" },
      { version: "legacy" },
      { priceId: rows[1]!.priceId },
      { productId: "" },
    ]) {
      const changed = rows.map((r, i) => (i === 0 ? { ...r, ...patch } : r)) as TestPriceMapping[];
      expect(auditTestMappings(changed).metadataMatches).toBe(false);
    }
    expect(auditTestMappings(rows.slice(1)).metadataMatches).toBe(false);
    expect(auditTestMappings([...rows, rows[0]!]).metadataMatches).toBe(false);
  });
});
