import { beforeEach, describe, expect, it } from "vitest";
import { canExecute, isSensitive, requiresApproval, SENSITIVE_KINDS } from "@/domain/approvals";
import { activeScope, contextForTier, inScope } from "@/domain/context";
import {
  canAddRoutine,
  canUseMemoryCategory,
  ESSENTIAL_ROUTINE_LIMIT,
  hasFeature,
  maxBusinesses,
  TIER_PRICE,
} from "@/domain/entitlements";
import {
  acceptSuggestion,
  canLearn,
  confirmMemory,
  editMemory,
  splitByStatus,
} from "@/domain/memory";
import { PERSONAL_SCOPE, type AutonomyMode, type MemoryRecord } from "@/domain/types";
import { demoServices } from "@/services/demo";
import { createSeed } from "@/store/seed";
import { __setStateForTests, getState } from "@/store/store";

const NOW = "2026-01-01T09:00:00.000Z";
const MODES: AutonomyMode[] = ["copilot", "assistant", "autopilot"];

beforeEach(() => {
  __setStateForTests(createSeed(NOW));
});

describe("tiers", () => {
  it("uses the provisional prices 19, 49 and 99", () => {
    expect(TIER_PRICE).toEqual({ essential: 19, pro: 49, omni: 99 });
  });

  it("gives Essential the core assistant but not the automation builder or business workspace", () => {
    expect(hasFeature("essential", "assistant.core")).toBe(true);
    expect(hasFeature("essential", "automation.builder")).toBe(false);
    expect(hasFeature("essential", "workspace.business")).toBe(false);
    expect(hasFeature("essential", "insights.proactive")).toBe(false);
  });

  it("gives Pro one business and the automation builder, but not Omni features", () => {
    expect(hasFeature("pro", "automation.builder")).toBe(true);
    expect(maxBusinesses("pro")).toBe(1);
    expect(hasFeature("pro", "workspace.multiBusiness")).toBe(false);
    expect(hasFeature("pro", "ai.routing")).toBe(false);
    expect(hasFeature("pro", "specialists.advanced")).toBe(false);
  });

  it("gives Omni everything, including several businesses", () => {
    expect(hasFeature("omni", "specialists.advanced")).toBe(true);
    expect(hasFeature("omni", "autonomy.expanded")).toBe(true);
    expect(maxBusinesses("omni")).toBeGreaterThan(1);
    expect(maxBusinesses("essential")).toBe(0);
  });

  it("limits routines on Essential only", () => {
    expect(canAddRoutine("essential", ESSENTIAL_ROUTINE_LIMIT - 1)).toBe(true);
    expect(canAddRoutine("essential", ESSENTIAL_ROUTINE_LIMIT)).toBe(false);
    expect(canAddRoutine("pro", 50)).toBe(true);
  });

  it("keeps advanced memory categories for Pro and above", () => {
    expect(canUseMemoryCategory("essential", "identity")).toBe(true);
    expect(canUseMemoryCategory("essential", "relationship")).toBe(false);
    expect(canUseMemoryCategory("pro", "relationship")).toBe(true);
  });

  it("keeps account, memory and settings when the tier changes", async () => {
    const before = getState();
    await demoServices.license.changeTier("omni");
    const after = getState();
    expect(after.license.tier).toBe("omni");
    expect(after.memories).toEqual(before.memories);
    expect(after.customer).toEqual(before.customer);
    expect(after.preferences).toEqual(before.preferences);
    expect(after.items).toEqual(before.items);
  });

  it("refuses the business context on Essential", async () => {
    const businessId = getState().businesses[0]?.id ?? null;
    await demoServices.license.changeTier("essential");
    expect(demoServices.workspace.setContext({ mode: "business", businessId }).ok).toBe(false);
    expect(getState().context.mode).toBe("personal");
  });
});

describe("sensitive actions", () => {
  it("covers purchases, transfers, messages, access changes and irreversible operations", () => {
    expect([...SENSITIVE_KINDS].sort()).toEqual([
      "access_change",
      "irreversible",
      "message",
      "purchase",
      "transfer",
    ]);
  });

  it("need approval at every autonomy level", () => {
    for (const mode of MODES) {
      for (const kind of SENSITIVE_KINDS) {
        expect(isSensitive(kind)).toBe(true);
        expect(requiresApproval(kind, mode)).toBe(true);
        expect(canExecute({ paused: false, kind, mode, approved: false })).toEqual({
          allowed: false,
          reason: "approval_required",
        });
        expect(canExecute({ paused: false, kind, mode, approved: true }).allowed).toBe(true);
      }
    }
  });

  it("lets routine actions run without approval only above Copilot", () => {
    expect(requiresApproval("organize", "copilot")).toBe(true);
    expect(requiresApproval("organize", "assistant")).toBe(false);
    expect(requiresApproval("reminder", "autopilot")).toBe(false);
  });
});

describe("emergency pause", () => {
  it("blocks every action, approved or not, in every mode", () => {
    for (const mode of MODES) {
      expect(canExecute({ paused: true, kind: "organize", mode, approved: true })).toEqual({
        allowed: false,
        reason: "paused",
      });
      expect(canExecute({ paused: true, kind: "purchase", mode, approved: true }).allowed).toBe(
        false,
      );
    }
  });

  it("stops approvals, routines and running work in the app", () => {
    demoServices.safety.setPaused(true);
    const s = getState();
    expect(s.paused).toBe(true);
    expect(s.executions.some((e) => e.status === "active")).toBe(false);

    const pending = s.approvals.find((a) => a.status === "pending");
    expect(pending).toBeDefined();
    expect(demoServices.approvals.approve(pending?.id ?? "").ok).toBe(false);
    expect(getState().approvals.find((a) => a.id === pending?.id)?.status).toBe("pending");

    const off = s.automations.find((a) => !a.enabled) ?? s.automations[0];
    expect(off).toBeDefined();
    demoServices.automation.setEnabled(off?.id ?? "", false);
    expect(demoServices.automation.setEnabled(off?.id ?? "", true).ok).toBe(false);

    const insight = s.insights[0];
    expect(insight).toBeDefined();
    expect(demoServices.insights.approve(insight?.id ?? "").ok).toBe(false);
  });

  it("allows approvals again once the pause is lifted", () => {
    demoServices.safety.setPaused(true);
    demoServices.safety.setPaused(false);
    const pending = getState().approvals.find((a) => a.status === "pending");
    expect(demoServices.approvals.approve(pending?.id ?? "").ok).toBe(true);
  });
});

describe("memory: confirmed versus inferred", () => {
  const inferred: MemoryRecord = {
    id: "m1",
    category: "preference",
    content: { en: "Prefers mornings", es: "Prefiere las mañanas" },
    status: "inferred",
    provenance: "inferred",
    sensitive: false,
    consent: "pending",
    retention: "until_deleted",
    reviewedAt: null,
    source: { en: "Noticed", es: "Observado" },
    updatedAt: NOW,
    confidence: "low",
    scope: PERSONAL_SCOPE,
    archived: false,
  };

  it("keeps a guess as inferred until the customer confirms or edits it", () => {
    expect(splitByStatus([inferred]).inferred).toHaveLength(1);
    expect(confirmMemory(inferred, NOW).status).toBe("confirmed");
    expect(editMemory(inferred, "x", NOW).status).toBe("confirmed");
  });

  it("stores an approved suggestion as confirmed", () => {
    const record = acceptSuggestion(
      {
        id: "s1",
        category: "goal",
        content: inferred.content,
        reason: inferred.source,
        scope: PERSONAL_SCOPE,
        createdAt: NOW,
      },
      "m2",
      NOW,
    );
    expect(record.status).toBe("confirmed");
  });

  it("leaves archived memories out of both lists", () => {
    const split = splitByStatus([{ ...inferred, archived: true }]);
    expect(split.inferred).toHaveLength(0);
    expect(split.confirmed).toHaveLength(0);
  });

  it("learns nothing while learning is paused or the category is off", () => {
    expect(canLearn({ paused: true, disabledCategories: [] }, "goal")).toBe(false);
    expect(canLearn({ paused: false, disabledCategories: ["goal"] }, "goal")).toBe(false);
    expect(canLearn({ paused: false, disabledCategories: ["goal"] }, "identity")).toBe(true);

    demoServices.memory.setPaused(true);
    const s = getState();
    const suggestion = s.memorySuggestions[0];
    expect(suggestion).toBeDefined();
    expect(demoServices.memory.acceptSuggestion(suggestion?.id ?? "").ok).toBe(false);
    expect(getState().memories).toHaveLength(s.memories.length);
  });
});

describe("personal and business separation", () => {
  it("shows a record only in the scope it belongs to", () => {
    const records = [
      { id: "a", scope: PERSONAL_SCOPE },
      { id: "b", scope: "biz_1" },
      { id: "c", scope: "biz_2" },
    ];
    expect(inScope(records, PERSONAL_SCOPE).map((r) => r.id)).toEqual(["a"]);
    expect(inScope(records, "biz_1").map((r) => r.id)).toEqual(["b"]);
    expect(inScope(records, "biz_2").map((r) => r.id)).toEqual(["c"]);
  });

  it("falls back to personal when no business is selected", () => {
    expect(activeScope({ mode: "business", businessId: null })).toBe(PERSONAL_SCOPE);
    expect(activeScope({ mode: "business", businessId: "biz_1" })).toBe("biz_1");
    expect(activeScope({ mode: "personal", businessId: "biz_1" })).toBe(PERSONAL_SCOPE);
  });

  it("creates new items inside the chosen scope only", () => {
    const businessId = getState().businesses[0]?.id ?? "";
    const item = demoServices.workspace.addItem({
      scope: businessId,
      category: "tasks",
      title: "Sample task",
    });
    expect(inScope(getState().items, PERSONAL_SCOPE).some((i) => i.id === item.id)).toBe(false);
    expect(inScope(getState().items, businessId).some((i) => i.id === item.id)).toBe(true);
  });
});

describe("tier limits are enforced behind the screens", () => {
  it("closes a second business when moving from OMNI to PRO, and every business on ESSENTIAL", async () => {
    await demoServices.license.changeTier("omni");
    const first = getState().businesses[0];
    const second = { ...first!, id: "biz_second", name: "Second Co" };
    __setStateForTests({
      ...getState(),
      businesses: [first!, second],
      context: { mode: "business", businessId: second.id },
    });

    expect(contextForTier(getState().context, "omni", getState().businesses).businessId).toBe(
      second.id,
    );
    await demoServices.license.changeTier("pro");
    expect(getState().context).toEqual({ mode: "business", businessId: first!.id });
    expect(getState().businesses).toHaveLength(2);

    await demoServices.license.changeTier("essential");
    expect(getState().context).toEqual({ mode: "personal", businessId: null });
    expect(getState().businesses).toHaveLength(2);
  });

  it("refuses to connect an integration the tier does not include", async () => {
    await demoServices.license.changeTier("essential");
    const locked = getState().integrations.find(
      (i) => i.minTier !== "essential" && i.state !== "planned",
    );
    expect(locked).toBeDefined();
    const result = await demoServices.integrations.connect(locked!.id);
    expect(result).toEqual({ ok: false, error: "locked" });
    expect(getState().integrations.find((i) => i.id === locked!.id)?.state).toBe(locked!.state);
  });

  it("refuses to accept a proactive suggestion on ESSENTIAL and allows it on PRO", async () => {
    const insight = getState().insights.find((i) => i.status === "new");
    expect(insight).toBeDefined();
    await demoServices.license.changeTier("essential");
    expect(demoServices.insights.approve(insight!.id)).toEqual({ ok: false, error: "locked" });
    expect(getState().insights.find((i) => i.id === insight!.id)?.status).toBe("new");
    await demoServices.license.changeTier("pro");
    expect(demoServices.insights.approve(insight!.id).ok).toBe(true);
  });
});
