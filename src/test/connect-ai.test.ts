import { describe, expect, it } from "vitest";
import { detectProvider } from "@/domain/connect-ai";

describe("detectProvider", () => {
  it("recognizes each provider from its key and leaves the rest to the customer", () => {
    expect(detectProvider(" sk-ant-abc123 ")).toBe("anthropic");
    expect(detectProvider("sk-proj-abc123")).toBe("openai");
    expect(detectProvider("AIzaSyAbc123")).toBe("google");
    expect(detectProvider("abc123")).toBeNull();
    expect(detectProvider("")).toBeNull();
  });
});
