import { describe, expect, it } from "vitest";
import { chooseChatModel } from "../../backend/contabo/model-preferences";

const own = "byok/openai/customer-model";
const prefs = { preferred: own, blocked: [], maxAgents: null };
describe("customer selected model", () => {
  it("honors an opted-in BYOK preference without a managed gateway", () => {
    expect(chooseChatModel(undefined, prefs, [])).toBe(own);
    expect(chooseChatModel(undefined, prefs, ["gateway"])).toBe(own);
  });
  it("does not fall back to another provider when the preferred BYOK model is blocked", () => {
    expect(chooseChatModel(undefined, { ...prefs, blocked: ["byok/openai/"] }, ["gateway"])).toBe(
      null,
    );
    expect(chooseChatModel(own, { ...prefs, blocked: [own] }, ["gateway"])).toBe(null);
  });
  it("keeps the existing explicit selection and never invents an unselected BYOK model", () => {
    expect(chooseChatModel("gateway", prefs, ["gateway"])).toBe("gateway");
    expect(chooseChatModel(undefined, { ...prefs, preferred: null }, [])).toBe(null);
    expect(chooseChatModel(undefined, { ...prefs, preferred: null }, ["gateway"])).toBe("gateway");
  });
});
