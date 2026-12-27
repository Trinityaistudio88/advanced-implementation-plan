import { describe, it, expect } from "vitest";
import {
  CREDIT_PACK,
  referenceMilliunits,
  selectModels,
  type RoutableModel,
  type RoutingContext,
  type RoutingRequest,
} from "../domain/intelligence-router";
import {
  routeIntelligence,
  NoProviderExecution,
  type RouterPorts,
} from "../server/intelligence-router.server";

const free: RoutableModel = {
  id: "local",
  connectionId: "local-conn",
  mode: "self_hosted",
  tasks: ["chat"],
  enabled: true,
  healthy: true,
  inputWeight: 1,
  outputWeight: 1,
  cacheWeight: 0,
};
const managed: RoutableModel = {
  ...free,
  id: "managed",
  connectionId: "managed-conn",
  mode: "managed",
  inputWeight: 8000,
  outputWeight: 8000,
};
const ctx: RoutingContext = {
  tier: "omni",
  active: true,
  authorizedConnections: ["local-conn", "managed-conn"],
  managedBalance: 625_000_000_000,
};
const request: RoutingRequest = {
  task: "chat",
  preferredModel: null,
  allowFallback: true,
  maxInputTokens: 100,
  maxOutputTokens: 100,
};
const identity = { customerId: "c1", workspaceId: "w1", requestId: "r1" };
describe("Prompt 05 router and reference usage", () => {
  it("keeps fractional multipliers, validates cache accounting and pack scale", () => {
    expect(CREDIT_PACK.referenceUnits).toBe(625_000_000);
    expect(referenceMilliunits(free, { input: 1000, output: 0, cachedInput: 0 })).toBe(1000);
    expect(referenceMilliunits(managed, { input: 100, output: 50, cachedInput: 0 })).toBe(
      1_200_000,
    );
    expect(referenceMilliunits(managed, { input: 1, output: 1, cachedInput: 2 })).toBeNull();
  });
  it("selects self-hosted first unless an authorized preferred model is selected", () => {
    expect(selectModels(ctx, request, [managed, free]).map((m) => m.id)).toEqual([
      "local",
      "managed",
    ]);
    expect(
      selectModels(ctx, { ...request, preferredModel: "managed" }, [free, managed])[0]?.id,
    ).toBe("managed");
    expect(
      selectModels({ ...ctx, authorizedConnections: ["local-conn"] }, request, [managed, free]).map(
        (m) => m.id,
      ),
    ).toEqual(["local"]);
    expect(selectModels({ ...ctx, managedBalance: 1 }, request, [managed])).toEqual([]);
    expect(selectModels({ ...ctx, active: false }, request, [free])).toEqual([]);
    expect(selectModels({ ...ctx, tier: "essential" }, request, [free, managed])).toHaveLength(1);
  });
  it("reserves before execution and settles actual usage", async () => {
    const calls: string[] = [];
    const ports: RouterPorts = {
      async reserve() {
        calls.push("reserve");
        return "res";
      },
      async infer() {
        calls.push("infer");
        return { text: "ok", usage: { input: 10, output: 5, cachedInput: 0 } };
      },
      async settle(_, n) {
        calls.push("settle:" + n);
      },
      async release() {
        calls.push("release");
      },
      async review() {
        calls.push("review");
      },
    };
    expect(
      await routeIntelligence(ports, identity, ctx, request, [free, managed], "hi"),
    ).toMatchObject({ ok: true, modelId: "local" });
    expect(calls).toEqual(["reserve", "infer", "settle:15"]);
  });
  it("does not fail over when a provider may already have charged", async () => {
    const called: string[] = [];
    const ports: RouterPorts = {
      async reserve() {
        return "res";
      },
      async infer(m) {
        called.push(m.id);
        throw new Error("timeout");
      },
      async settle() {},
      async release() {},
      async review() {
        called.push("review");
      },
    };
    expect(await routeIntelligence(ports, identity, ctx, request, [free, managed], "hi")).toEqual({
      ok: false,
      code: "reconciliation_required",
    });
    expect(called).toEqual(["local", "review"]);
  });
  it("falls back only after confirmed nonexecution and a new reservation", async () => {
    const called: string[] = [];
    const ports: RouterPorts = {
      async reserve(_, m) {
        called.push("reserve:" + m.id);
        return m.id;
      },
      async infer(m) {
        if (m.id === "local") throw new NoProviderExecution();
        return { text: "ok", usage: { input: 1, output: 1, cachedInput: 0 } };
      },
      async settle(id) {
        called.push("settle:" + id);
      },
      async release(id) {
        called.push("release:" + id);
      },
      async review() {},
    };
    expect(
      await routeIntelligence(ports, identity, ctx, request, [managed, free], "hi"),
    ).toMatchObject({ ok: true, modelId: "managed" });
    expect(called).toEqual(["reserve:local", "release:local", "reserve:managed", "settle:managed"]);
  });
});
