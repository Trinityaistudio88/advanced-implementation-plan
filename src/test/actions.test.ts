import { describe, expect, it } from "vitest";
import { buildRequest } from "../domain/actions/connectors";
import { isPrivateAddress, publicUrl } from "../domain/actions/network";
import { parseSafetyCommand } from "../domain/safety-commands";
import { canMove, canonical, decide, mcpRisk, parseInput, TOOLS } from "../domain/actions/registry";

describe("network rules", () => {
  it("refuses private, loopback, metadata and tunnelled addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fc00::1",
      "fe80::1",
      "::ffff:10.0.0.1",
      "::ffff:7f00:1",
      "2002:0a00:0001::",
      "64:ff9b::a00:1",
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111"])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it("accepts only plain public web addresses", () => {
    expect(publicUrl("https://example.com/a?b=1")).not.toBeNull();
    for (const bad of [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "http://localhost/",
      "http://127.0.0.1/",
      "http://2130706433/",
      "http://[::1]/",
      "http://intranet/",
      "https://a.internal/",
      "https://user:pass@example.com/",
      "https://example.com:8443/",
    ])
      expect(publicUrl(bad), bad).toBeNull();
  });
});

describe("action policy", () => {
  it("never lets a change run without approval", () => {
    expect(decide(1, "read_automatically")).toBe("automatic");
    expect(decide(1, "ask_always")).toBe("approval");
    expect(decide(3, "read_automatically")).toBe("approval");
    expect(decide(4, "read_automatically")).toBe("approval_with_confirmation");
    expect(decide(5, "read_automatically")).toBe("denied");
  });
  it("lets server hints raise risk but never lower it", () => {
    expect(mcpRisk({ enabled: false, mode: "read", destructiveHint: false })).toBe(5);
    expect(mcpRisk({ enabled: true, mode: "read", destructiveHint: false })).toBe(1);
    expect(mcpRisk({ enabled: true, mode: "change", destructiveHint: false })).toBe(3);
    expect(mcpRisk({ enabled: true, mode: "read", destructiveHint: true })).toBe(4);
  });
  it("normalizes input and drops unknown fields", () => {
    expect(parseInput("browser.read", { url: "https://example.com", cookie: "x" })).toEqual({
      url: "https://example.com/",
    });
    const act = { url: "https://example.com", expectText: "ok" };
    expect(parseInput("browser.act", { ...act, steps: [{ action: "evaluate" }] })).toBeNull();
    expect(
      parseInput("browser.act", { ...act, steps: [{ action: "goto", url: "http://10.0.0.1" }] }),
    ).toBeNull();
    expect(
      parseInput("browser.act", { ...act, steps: [{ action: "click", selector: "#go" }] }),
    ).not.toBeNull();
  });
  it("binds approval to values, never retries changes and never reopens final states", () => {
    expect(canonical({ b: 1, a: [2] })).toBe(canonical({ a: [2], b: 1 }));
    for (const tool of Object.values(TOOLS)) if (tool.sideEffects) expect(tool.maxRetries).toBe(0);
    expect(canMove("completed", "queued")).toBe(false);
    expect(canMove("outcome_uncertain", "queued")).toBe(false);
  });
});

describe("connectors and chat safety commands", () => {
  it("builds one exact request and refuses anything outside the operation", () => {
    expect(buildRequest("github", "list_issues", { owner: "a b", repo: "r" })).toEqual({
      url: "https://api.github.com/repos/a%20b/r/issues",
      method: "GET",
    });
    for (const args of [
      { owner: "..", repo: "r" },
      { owner: "a" },
      { owner: "a", repo: "r", x: 1 },
    ])
      expect(buildRequest("github", "list_issues", args)).toBeNull();
    expect(
      buildRequest("google", "send_mail", { to: "a@b.co\r\nBcc: c@d.co", subject: "s", text: "t" }),
    ).toBeNull();
    expect(buildRequest("google", "nothing", {})).toBeNull();
  });
  it("only ever stops things, and only on an exact message", () => {
    expect(parseSafetyCommand("Stop all actions.")).toBe("stop_actions");
    expect(parseSafetyCommand("pausa las misiones")).toBe("pause_missions");
    for (const text of ["how do I stop all actions?", "approve all actions", "allow actions"])
      expect(parseSafetyCommand(text)).toBeNull();
  });
});
