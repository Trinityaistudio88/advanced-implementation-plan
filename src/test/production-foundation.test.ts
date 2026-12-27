import { describe, it, expect } from "vitest";
import { projectFulfillment, type VerifiedOrder } from "../domain/fulfillment";
import {
  authorizeRecord,
  eligibleMemory,
  type AccessContext,
  type OwnedMemory,
} from "../domain/production-access";

const order = (
  id: string,
  sequence: number,
  skus: VerifiedOrder["skus"],
  paidMinor: number,
  patch: Partial<VerifiedOrder> = {},
): VerifiedOrder => ({
  id,
  sequence,
  skus,
  paidMinor,
  currency: "USD",
  state: "paid",
  customerId: "c1",
  workspaceId: "w1",
  paymentId: "pay-" + id,
  ...patch,
});
const base = order("base", 1, ["TRI-ESSENTIAL"], 1900);
const pro = order("pro", 2, ["TRI-UP-ESS-PRO"], 3000);
const omni = order("omni", 3, ["TRI-UP-PRO-OMNI"], 5000);
const pack = order("pack", 4, ["TRI-PACK-QUICKSTART"], 900);
const project = (orders: VerifiedOrder[]) => projectFulfillment("c1", "w1", orders);

describe("verified purchase projection", () => {
  it("handles out-of-order delivery and sequential upsells", () => {
    expect(project([pack, omni, base, pro])).toMatchObject({
      tier: "omni",
      packs: ["quickstart"],
      review: [],
    });
  });
  it("supports a direct Essential to Omni upgrade", () => {
    expect(project([base, order("direct", 2, ["TRI-UP-ESS-OMNI"], 8000)]).tier).toBe("omni");
  });
  it("supports all three direct tier purchases", () => {
    expect(project([base]).tier).toBe("essential");
    expect(project([order("p", 1, ["TRI-PRO"], 4900)]).tier).toBe("pro");
    expect(project([order("o", 1, ["TRI-OMNI"], 9900)]).tier).toBe("omni");
  });
  it("supports initial tier and enhancement in one verified order", () => {
    expect(
      project([order("bundle", 1, ["TRI-ESSENTIAL", "TRI-PACK-QUICKSTART"], 2800)]).packs,
    ).toEqual(["quickstart"]);
  });
  it("revokes dependent upgrades after the base is refunded", () => {
    expect(project([{ ...base, state: "refunded" }, pro, omni, pack])).toMatchObject({
      tier: null,
      packs: [],
    });
  });
  it("removes only a refunded independent enhancement", () => {
    expect(project([base, pro, { ...pack, state: "refunded" }])).toMatchObject({
      tier: "pro",
      packs: [],
    });
  });
  it("rejects duplicate payment identity and cross-tenant orders", () => {
    expect(project([base, { ...pro, paymentId: base.paymentId }]).tier).toBeNull();
    expect(project([{ ...base, workspaceId: "other" }]).tier).toBeNull();
  });
  it("rejects underpayment, wrong currency, unknown SKU and multiple tier items", () => {
    expect(project([{ ...base, paidMinor: 1 }]).tier).toBeNull();
    expect(project([{ ...base, currency: "EUR" }]).tier).toBeNull();
    expect(
      project([{ ...base, skus: ["UNKNOWN"] as unknown as VerifiedOrder["skus"] }]).tier,
    ).toBeNull();
    expect(project([order("bad", 1, ["TRI-ESSENTIAL", "TRI-PRO"], 6800)]).tier).toBeNull();
  });
  it("does not grant disputed, partially refunded or unqualified purchases", () => {
    expect(project([{ ...base, state: "disputed" }]).tier).toBeNull();
    expect(project([{ ...base, state: "partial_refund" }]).tier).toBeNull();
    expect(project([pro, pack]).tier).toBeNull();
  });
  it("does not grant repeat upgrades or enhancements", () => {
    const result = project([base, pro, pack, order("again", 5, ["TRI-PACK-QUICKSTART"], 900)]);
    expect(result.packs).toEqual(["quickstart"]);
    expect(result.review).toHaveLength(1);
  });
});

const access: AccessContext = {
  customerId: "c1",
  workspaceId: "w1",
  sessionActive: true,
  membershipActive: true,
  license: { status: "active", tier: "essential" },
  allowedScopes: ["personal"],
};
const row: OwnedMemory = {
  customerId: "c1",
  workspaceId: "w1",
  scope: "personal",
  memory: {
    id: "m1",
    scope: "personal",
    category: "preference",
    content: "Brief answers",
    status: "confirmed",
    provenance: "user_supplied",
    sensitive: false,
    consent: "explicit",
    retention: "until_deleted",
    reviewedAt: null,
    source: "User",
    updatedAt: "2026-12-01T00:00:00Z",
    confidence: "high",
    archived: false,
  },
};
const now = Date.parse("2026-12-27T00:00:00Z");
const controls = { paused: false, disabledCategories: [] };
describe("workspace and memory authorization", () => {
  it("denies revoked sessions, wrong tenant, wrong scope, and higher features", () => {
    expect(authorizeRecord(access, row, "memory.basic")).toBe(true);
    expect(authorizeRecord({ ...access, sessionActive: false }, row, "memory.basic")).toBe(false);
    expect(authorizeRecord({ ...access, membershipActive: false }, row, "memory.basic")).toBe(
      false,
    );
    expect(authorizeRecord(access, { ...row, workspaceId: "other" }, "memory.basic")).toBe(false);
    expect(authorizeRecord(access, { ...row, scope: "business" }, "memory.basic")).toBe(false);
    expect(authorizeRecord(access, row, "ai.routing")).toBe(false);
    expect(
      authorizeRecord(
        { ...access, license: { ...access.license, status: "refunded" } },
        row,
        "memory.basic",
      ),
    ).toBe(false);
  });
  it("retrieves only permitted confirmed explicit recent non-sensitive memory", () => {
    expect(eligibleMemory(access, "personal", [row], controls, now)).toHaveLength(1);
    for (const memory of [
      { ...row.memory, sensitive: true },
      { ...row.memory, archived: true },
      { ...row.memory, consent: "pending" as const },
      { ...row.memory, status: "inferred" as const },
      { ...row.memory, updatedAt: "invalid" },
      { ...row.memory, updatedAt: "2020-01-01" },
      { ...row.memory, category: "business" as const },
      { ...row.memory, scope: "business" },
    ])
      expect(eligibleMemory(access, "personal", [{ ...row, memory }], controls, now)).toEqual([]);
    expect(eligibleMemory(access, "personal", [row], { ...controls, paused: true }, now)).toEqual(
      [],
    );
    expect(eligibleMemory(access, "business", [row], controls, now)).toEqual([]);
  });
});
