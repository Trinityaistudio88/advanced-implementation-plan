import { beforeEach, describe, expect, it } from "vitest";
import { happyPath, transition, type TrinityAction } from "@/domain/actions";
import { requiresApproval } from "@/domain/approvals";
import { COMMANDS } from "@/domain/commands";
import { QUICKSTART } from "@/domain/enhancements";
import { allowedInSimulation, lifecycleState, sanitizeProps } from "@/domain/events";
import { deliverInsights, isQuietNow } from "@/domain/insights";
import { milestones, nextSuggestions, type JourneyInput } from "@/domain/journey";
import { confirmMemory, memoryOrigin, OUTDATED_AFTER_DAYS } from "@/domain/memory";
import { OBJECTIVES, personalize, recommendTier } from "@/domain/personalization";
import {
  buildOrder,
  canDemoAdvance,
  CATALOG,
  offerForFeature,
  tierQuote,
  upgradeQuotes,
} from "@/domain/pricing";
import { demoServices } from "@/services/demo";
import { createSeed } from "@/store/seed";
import { __setStateForTests, getState, setState } from "@/store/store";

const NOW = "2026-01-01T09:00:00.000Z";
const dollars = (cents: number) => cents / 100;

beforeEach(() => {
  __setStateForTests(createSeed(NOW));
});

describe("upgrade pricing", () => {
  it("charges $30 from Essential to Pro", () => {
    expect(dollars(tierQuote("essential", "pro")?.due.amount ?? 0)).toBe(30);
  });
  it("charges $80 from Essential to Omni", () => {
    expect(dollars(tierQuote("essential", "omni")?.due.amount ?? 0)).toBe(80);
  });
  it("charges $50 from Pro to Omni", () => {
    expect(dollars(tierQuote("pro", "omni")?.due.amount ?? 0)).toBe(50);
  });
  it("gives a new customer the full prices 19, 49 and 99", () => {
    expect(upgradeQuotes(null).map((q) => dollars(q.due.amount))).toEqual([19, 49, 99]);
  });
  it("offers Omni nothing, and never offers a tier already owned", () => {
    expect(upgradeQuotes("omni")).toEqual([]);
    expect(tierQuote("pro", "pro")).toBeNull();
    expect(tierQuote("pro", "essential")).toBeNull();
    expect(upgradeQuotes("pro").map((q) => q.target)).toEqual(["omni"]);
  });
  it("credits the license value already paid", () => {
    const quote = tierQuote("essential", "omni");
    expect(dollars(quote?.credit.amount ?? 0)).toBe(19);
    expect(dollars(quote?.list.amount ?? 0)).toBe(99);
  });
  it("lists the ten products including QuickStart and the three token packs", () => {
    expect(CATALOG.map((p) => p.sku).sort()).toEqual([
      "TRI-CREDIT-69",
      "TRI-ESSENTIAL",
      "TRI-OMNI",
      "TRI-PACK-QUICKSTART",
      "TRI-PRO",
      "TRI-TOKENS-M",
      "TRI-TOKENS-S",
      "TRI-UP-ESS-OMNI",
      "TRI-UP-ESS-PRO",
      "TRI-UP-PRO-OMNI",
    ]);
    expect(dollars(CATALOG.find((p) => p.sku === "TRI-CREDIT-69")?.price.amount ?? 0)).toBe(69);
    expect(dollars(CATALOG.find((p) => p.sku === "TRI-PACK-QUICKSTART")?.price.amount ?? 0)).toBe(
      9,
    );
  });
  it("offers an upgrade for a locked feature and none for an included one", () => {
    expect(offerForFeature("essential", "workspace.business")?.target).toBe("pro");
    expect(offerForFeature("pro", "workspace.multiBusiness")?.target).toBe("omni");
    expect(offerForFeature("pro", "workspace.business")).toBeNull();
    expect(offerForFeature("omni", "ai.routing")).toBeNull();
  });
});

describe("orders and the QuickStart pack", () => {
  it("adds the pack to an upgrade and totals the order", () => {
    const order = buildOrder({
      currentTier: "essential",
      targetTier: "pro",
      packs: ["quickstart"],
      ownedPacks: [],
    });
    expect(order.ok && dollars(order.value.total.amount)).toBe(39);
  });
  it("refuses a pack the customer already owns", () => {
    expect(
      buildOrder({
        currentTier: "pro",
        targetTier: null,
        packs: ["quickstart"],
        ownedPacks: ["quickstart"],
      }),
    ).toEqual({ ok: false, error: "pack_owned" });
  });
  it("refuses a tier the customer already owns and an empty order", () => {
    expect(
      buildOrder({ currentTier: "omni", targetTier: "pro", packs: [], ownedPacks: [] }),
    ).toEqual({ ok: false, error: "tier_owned" });
    expect(buildOrder({ currentTier: "pro", targetTier: null, packs: [], ownedPacks: [] })).toEqual(
      { ok: false, error: "nothing_to_buy" },
    );
  });
  it("never lets the demonstration mark a payment as verified", () => {
    expect(canDemoAdvance("payment_pending", "payment_verified")).toBe(false);
    expect(canDemoAdvance("verification_unavailable", "payment_verified")).toBe(false);
    expect(canDemoAdvance("payment_pending", "license_active")).toBe(false);
  });
  it("has twelve templates", () => {
    expect(QUICKSTART.templates).toHaveLength(12);
  });

  it("runs the demonstration checkout without a verified payment and blocks a second pack purchase", async () => {
    const placed = demoServices.checkout.place({
      targetTier: "omni",
      packs: ["quickstart"],
      email: "sam@example.com",
    });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(dollars(placed.value.total.amount)).toBe(59);
    const checked = await demoServices.checkout.checkPayment(placed.value.id);
    expect(checked.ok && checked.value.status).toBe("verification_unavailable");
    const memories = getState().memories.length;
    const active = await demoServices.checkout.activateDemo(placed.value.id);
    expect(active.ok && active.value.status).toBe("license_active");
    expect(getState().license.tier).toBe("omni");
    expect(getState().license.status).toBe("demo");
    expect(getState().ownedPacks).toEqual(["quickstart"]);
    expect(getState().memories).toHaveLength(memories);
    expect(getState().events.some((e) => e.type === "payment_verified")).toBe(false);
    expect(
      demoServices.checkout.place({
        targetTier: null,
        packs: ["quickstart"],
        email: "sam@example.com",
      }),
    ).toEqual({ ok: false, error: "pack_owned" });
  });

  it("installs a template switched off, and only for an owner on a plan with routines", () => {
    expect(demoServices.enhancements.installTemplate("qs_morning")).toEqual({
      ok: false,
      error: "not_owned",
    });
    demoServices.enhancements.setOwned("quickstart", true);
    const installed = demoServices.enhancements.installTemplate("qs_morning");
    expect(installed.ok && installed.value.enabled).toBe(false);
    setState((s) => ({ license: { ...s.license, tier: "essential" } }));
    expect(demoServices.enhancements.installTemplate("qs_evening")).toEqual({
      ok: false,
      error: "locked",
    });
  });
});

describe("personalization", () => {
  it("has the twelve objectives", () => {
    expect(OBJECTIVES).toHaveLength(12);
  });
  it("recommends Essential for personal objectives and Pro for business ones", () => {
    expect(recommendTier(["personal_life", "organized"]).tier).toBe("essential");
    expect(recommendTier(["business"]).tier).toBe("pro");
    expect(recommendTier(["automate"]).tier).toBe("pro");
  });
  it("recommends Omni only for someone building businesses across several projects", () => {
    expect(recommendTier(["business", "build_business"]).tier).toBe("pro");
    expect(recommendTier(["business", "build_business", "projects"]).tier).toBe("omni");
  });
  it("puts the commands of the chosen objectives first and hides ones the plan cannot run", () => {
    const feature = (id: string) => COMMANDS.find((c) => c.id === id)?.feature;
    expect(personalize(["business"], "pro", feature).commands[0]).toBe("plan_business_week");
    expect(personalize(["business"], "essential", feature).commands).not.toContain(
      "plan_business_week",
    );
    expect(personalize([], "essential", feature).commands.length).toBeGreaterThan(0);
  });
});

describe("proactive suggestions respect the customer's settings", () => {
  const prefs = () => createSeed(NOW).preferences.notifications;
  const insights = () => createSeed(NOW).insights;
  const at = (h: number) => new Date(2026, 0, 5, h, 0, 0);

  it("knows quiet hours that cross midnight", () => {
    const quiet = { enabled: true, start: "22:00", end: "07:00" };
    expect(isQuietNow(quiet, 23 * 60)).toBe(true);
    expect(isQuietNow(quiet, 6 * 60)).toBe(true);
    expect(isQuietNow(quiet, 12 * 60)).toBe(false);
    expect(isQuietNow({ ...quiet, enabled: false }, 23 * 60)).toBe(false);
  });
  it("holds every suggestion during quiet hours", () => {
    expect(
      deliverInsights(insights(), prefs(), at(23)).every((d) => d.delivery === "held_quiet"),
    ).toBe(true);
  });
  it("shows at most one with 'Only what matters', the most urgent first", () => {
    const shown = deliverInsights(insights(), { ...prefs(), frequency: "minimal" }, at(12)).filter(
      (d) => d.delivery === "show",
    );
    expect(shown).toHaveLength(1);
    expect(shown[0]?.insight.urgency).toBe("high");
  });
  it("shows nothing when suggestions are turned off", () => {
    const n = prefs();
    expect(
      deliverInsights(
        insights(),
        { ...n, channels: { ...n.channels, insights: false } },
        at(12),
      ).every((d) => d.delivery === "off"),
    ).toBe(true);
  });
  it("hides a snoozed suggestion until its time", () => {
    const id = getState().insights[0]?.id ?? "";
    demoServices.insights.snooze(id, 24);
    const delivered = deliverInsights(
      getState().insights,
      { ...prefs(), frequency: "frequent" },
      new Date(),
    );
    expect(delivered.find((d) => d.insight.id === id)?.delivery).toBe("snoozed");
  });
});

describe("action lifecycle", () => {
  const draft: TrinityAction = {
    id: "a",
    commandId: "add_task",
    scope: "personal",
    capability: "x",
    title: "x",
    intent: "x",
    input: "",
    permissions: [],
    approvalRequired: false,
    status: "draft",
    evidence: null,
    error: null,
    recovery: null,
    history: [],
    createdAt: NOW,
    updatedAt: NOW,
    simulated: true,
  };

  it("passes through approval when one is required", () => {
    expect(happyPath(true)).toContain("awaiting_approval");
    expect(happyPath(false)).not.toContain("awaiting_approval");
  });
  it("refuses to skip steps", () => {
    expect(transition(draft, "running", NOW)).toBeNull();
    expect(transition(draft, "completed_verified", NOW)).toBeNull();
  });
  it("never shows an action as completed without evidence", () => {
    const pending = { ...draft, status: "verification_pending" as const };
    expect(transition(pending, "completed_verified", NOW)).toBeNull();
    expect(transition(pending, "completed_verified", NOW, { evidence: "done" })?.status).toBe(
      "completed_verified",
    );
  });

  it("waits for approval in Copilot and runs once approved", async () => {
    const tasks = () => getState().items.filter((i) => i.category === "tasks").length;
    const before = tasks();
    const proposed = await demoServices.commands.run("add_task", { approved: false });
    expect(proposed.ok && proposed.value.action?.status).toBe("awaiting_approval");
    expect(tasks()).toBe(before);
    const id = proposed.ok ? (proposed.value.action?.id ?? "") : "";
    expect((await demoServices.execution.approve(id)).ok).toBe(true);
    const action = getState().actions.find((a) => a.id === id);
    expect(action?.status).toBe("completed_verified");
    expect(action?.evidence).not.toBeNull();
    expect(tasks()).toBe(before + 1);
  });
  it("refuses to run while the emergency pause is on", async () => {
    demoServices.safety.setPaused(true);
    expect(await demoServices.commands.run("add_task", { approved: true })).toEqual({
      ok: false,
      error: "paused",
    });
  });
  it("refuses a command the plan does not include", async () => {
    setState((s) => ({ license: { ...s.license, tier: "essential" } }));
    expect(await demoServices.commands.run("plan_business_week", { approved: true })).toEqual({
      ok: false,
      error: "locked",
    });
  });
  it("stops retrying at the customer's limit", async () => {
    setState({ businesses: [] });
    demoServices.recovery.configure({ maxRetries: 1 });
    const run = await demoServices.commands.run("plan_business_week", { approved: true });
    const id = run.ok ? (run.value.action?.id ?? "") : "";
    expect(getState().actions.find((a) => a.id === id)?.status).toBe("failed");
    await demoServices.execution.retry(id);
    expect(await demoServices.execution.retry(id)).toEqual({ ok: false, error: "retry_limit" });
  });
  it("asks every time for a kind the customer listed during calibration", () => {
    expect(requiresApproval("organize", "autopilot")).toBe(false);
    expect(requiresApproval("organize", "autopilot", ["organize"])).toBe(true);
  });
});

describe("memory origin", () => {
  it("separates guesses, facts and facts that may be outdated", () => {
    const [fact] = createSeed(NOW).memories;
    if (!fact) throw new Error("seed has no memory");
    const now = new Date(NOW).getTime();
    expect(memoryOrigin({ ...fact, provenance: "inferred", status: "inferred" }, now)).toBe(
      "inferred",
    );
    expect(memoryOrigin({ ...fact, updatedAt: NOW, reviewedAt: NOW }, now)).toBe(fact.provenance);
    const old = new Date(now - (OUTDATED_AFTER_DAYS + 1) * 24 * 3600000).toISOString();
    expect(memoryOrigin({ ...fact, updatedAt: old, reviewedAt: old }, now)).toBe("outdated");
    expect(
      confirmMemory({ ...fact, provenance: "inferred", status: "inferred" }, NOW).provenance,
    ).toBe("confirmed_fact");
  });
  it("moves a memory only to a workspace the plan includes", () => {
    const id = getState().memories[0]?.id ?? "";
    expect(demoServices.memory.move(id, "biz_northlight").ok).toBe(true);
    setState((s) => ({ license: { ...s.license, tier: "essential" } }));
    expect(demoServices.memory.move(id, "biz_northlight")).toEqual({ ok: false, error: "locked" });
    expect(demoServices.memory.move(id, "personal").ok).toBe(true);
  });
});

describe("learning journey", () => {
  const input = (): JourneyInput => {
    const s = createSeed(NOW);
    return {
      customerName: "",
      assistant: s.assistant,
      preferences: s.preferences,
      tier: s.license.tier,
      providers: s.providers,
      integrations: s.integrations,
      automations: s.automations,
      items: s.items,
      memories: s.memories,
      businesses: s.businesses,
      learningPaused: false,
      decidedApprovals: 0,
      completedActions: 0,
    };
  };
  it("has six milestones built from real setup, with no scores", () => {
    const list = milestones(input());
    expect(list).toHaveLength(6);
    expect(list.every((m) => !("score" in m))).toBe(true);
    expect(list[0]?.status).toBe("not_started");
  });
  it("reaches the first milestone only when its steps are done", () => {
    const base = input();
    const done = milestones({
      ...base,
      customerName: "Sam",
      preferences: { ...base.preferences, objectives: ["organized"] },
      assistant: {
        ...base.assistant,
        calibration: { ...base.assistant.calibration, status: "done" },
      },
    });
    expect(done[0]?.status).toBe("done");
  });
  it("never suggests a purchase and hides dismissed suggestions", () => {
    const essential = { ...input(), tier: "essential" as const };
    expect(nextSuggestions(essential, [], 20).some((s) => s.to === "/plans")).toBe(false);
    const first = nextSuggestions(essential, [])[0];
    expect(nextSuggestions(essential, [first?.id ?? ""]).some((s) => s.id === first?.id)).toBe(
      false,
    );
  });
});

describe("product events", () => {
  it("keeps only allow-listed properties", () => {
    expect(sanitizeProps({ tier: "pro", message: "private text", memory: "secret" })).toEqual({
      tier: "pro",
    });
  });
  it("never records a verified payment from the demonstration", () => {
    expect(allowedInSimulation("payment_verified")).toBe(false);
    demoServices.analytics.track("payment_verified");
    demoServices.analytics.track("upgrade_viewed", { tier: "pro" });
    expect(getState().events.map((e) => e.type)).toEqual(["upgrade_viewed"]);
    expect(getState().events[0]?.environment).toBe("simulation");
  });
  it("derives the customer lifecycle state", () => {
    const base = {
      signedIn: true,
      onboarded: true,
      licenseStatus: "demo" as const,
      completedActions: 0,
      expiredIntegrations: 0,
    };
    expect(lifecycleState({ ...base, signedIn: false })).toBe("visitor");
    expect(lifecycleState({ ...base, onboarded: false })).toBe("onboarding");
    expect(lifecycleState(base)).toBe("licensed");
    expect(lifecycleState({ ...base, completedActions: 1 })).toBe("activated");
    expect(lifecycleState({ ...base, expiredIntegrations: 1 })).toBe("disconnected_integration");
  });
});
