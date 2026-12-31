import { afterEach, describe, expect, it, vi } from "vitest";
import { reconcileHistory } from "@/domain/conversation-sync";
import { foregroundRefresh } from "@/integrations/foreground-refresh";
import type { Conversation } from "@/domain/types";

const conversation = (id: string, count = 1, scope = "personal"): Conversation => ({
  id,
  title: id,
  scope,
  updatedAt: "2026-12-31T12:00:00.000Z",
  messages: Array.from({ length: count }, (_, i) => ({
    id: id + i,
    role: "user" as const,
    text: "message",
    simulated: false,
    createdAt: "2026-12-31T12:00:00.000Z",
  })),
});

describe("cross-device history reconciliation", () => {
  it("uses server detail, retains local empty drafts, and removes deleted server records", () => {
    const active = conversation("active", 3);
    const draft = conversation("draft", 0);
    const result = reconcileHistory(
      [conversation("active"), conversation("new")],
      [conversation("active"), conversation("deleted"), draft],
      "active",
      active,
    );
    expect(result.conversations).toEqual([active, conversation("new"), draft]);
    expect(result.activeConversationId).toBe("active");
  });
  it("does not trust detail from another scope or retain a deleted active record", () => {
    const summary = conversation("active");
    expect(
      reconcileHistory([summary], [], "active", conversation("active", 3, "business"))
        .conversations,
    ).toEqual([summary]);
    expect(reconcileHistory([], [summary], "active", null)).toEqual({
      conversations: [],
      activeConversationId: null,
    });
  });
  it("keeps messages the server never stored, in place, without reviving deleted history", () => {
    const local = (id: string) => ({ ...conversation(id, 1).messages[0]!, id, localOnly: true });
    const server = conversation("a", 2);
    const [first, second] = server.messages;
    const device = { ...server, messages: [local("before"), first!, local("error"), second!] };
    expect(
      reconcileHistory([server], [device], "a", server).conversations[0]!.messages.map((m) => m.id),
    ).toEqual(["before", "a0", "error", "a1"]);
    // A safety command typed into a new chat stays open although no server record exists.
    const unsaved = { ...conversation("s", 0), messages: [local("stop"), local("stopped")] };
    expect(reconcileHistory([], [unsaved], "s", null)).toEqual({
      conversations: [unsaved],
      activeConversationId: "s",
    });
    // Saved history that disappeared was deleted on another device, local notes included.
    expect(reconcileHistory([], [device], "a", null).conversations).toEqual([]);
  });
  it("does not duplicate a draft when the same identifier is present on the server", () => {
    const server = conversation("a");
    expect(reconcileHistory([server], [conversation("a", 0)], "a", server).conversations).toEqual([
      server,
    ]);
  });
});

describe("foreground refresh", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  it("debounces focus events, skips hidden pages and stops after cleanup", async () => {
    vi.useFakeTimers();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const task = vi.fn(async () => {});
    const stop = foregroundRefresh(task, 30000);
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("focus"));
    expect(task).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(30000);
    expect(task).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(60000);
    expect(task).toHaveBeenCalledTimes(2);
  });
  it("does not overlap slow reads", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    let release!: () => void;
    const task = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    const stop = foregroundRefresh(task, 30000);
    await vi.advanceTimersByTimeAsync(60000);
    expect(task).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(30000);
    expect(task).toHaveBeenCalledTimes(2);
    release();
    stop();
  });
});
