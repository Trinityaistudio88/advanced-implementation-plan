import { describe, expect, it } from "vitest";
import {
  isBriefRequest,
  isStopRequest,
  spokenBrief,
  voiceContextAllowed,
  wakeCommand,
} from "@/domain/handsfree";

describe("wake phrase", () => {
  it.each([
    ["Hey Trinity, plan my day", "plan my day"],
    ["trinity what's on today", "what's on today"],
    ["Oye Trinity", ""],
    ["OK Jarvis. Stop", "Stop"],
  ])("%s", (heard, command) => expect(wakeCommand(heard)).toBe(command));
  it("ignores speech that is not addressed to it", () => {
    expect(wakeCommand("the holy trinity is a doctrine")).toBeNull();
    expect(wakeCommand("trinitys report")).toBeNull();
    expect(wakeCommand("")).toBeNull();
  });
  it("knows stop and brief requests in both languages", () => {
    expect(isStopRequest("Stop listening.")).toBe(true);
    expect(isStopRequest("stop the campaign on Friday")).toBe(false);
    expect(isBriefRequest("¿Qué tengo hoy?")).toBe(true);
  });
});

describe("spoken brief", () => {
  const base = { name: "Ana", hour: 9, today: "2027-01-01", tasks: [], approvals: 0 };
  it("counts only what is there and names the most urgent task", () => {
    const text = spokenBrief(
      {
        ...base,
        approvals: 2,
        tasks: [
          { title: "Later", date: "2027-02-01" },
          { title: "Invoice", date: "2026-12-30" },
        ],
      },
      "en",
    );
    expect(text).toContain("Good morning, Ana.");
    expect(text).toContain("Due today or overdue: 1.");
    expect(text).toContain("Waiting for your approval: 2.");
    expect(text).toContain("Start with: Invoice.");
  });
  it("stays short with an empty workspace", () => {
    expect(spokenBrief({ ...base, name: "" }, "es")).toBe(
      "Buenos días. Tareas abiertas: 0. Para hoy o atrasadas: 0.",
    );
  });
});

describe("voice context", () => {
  const current = {
    hidden: false,
    paused: false,
    currentScope: "personal",
    sessionScope: "personal",
  };
  it("allows only a visible, unpaused, unchanged workspace", () => {
    expect(voiceContextAllowed(current)).toBe(true);
    expect(voiceContextAllowed({ ...current, hidden: true })).toBe(false);
    expect(voiceContextAllowed({ ...current, paused: true })).toBe(false);
    expect(voiceContextAllowed({ ...current, currentScope: "business-1" })).toBe(false);
  });
});
