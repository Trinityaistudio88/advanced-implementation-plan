import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseSteps } from "../domain/actions/registry";
import { LiveActions } from "../integrations/LiveActions";
import { LiveStudio } from "../integrations/LiveStudio";

const overview = {
  code: "ok",
  control: { stopped: false, autonomy: "ask_always" },
  canWrite: true,
  connections: [],
  watches: [],
  providers: [],
  googleAvailable: false,
  actions: [
    {
      id: "a1",
      tool: "browser.act",
      input: { url: "https://example.com/", expectText: "Sent" },
      risk: 3,
      digest: "d".repeat(64),
      status: "awaiting_approval",
      code: null,
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("actions screen", () => {
  it("shows the exact values and approves with their digest", async () => {
    const send = vi.fn(async (_url: string, init?: RequestInit) =>
      Response.json(init?.method ? { code: "queued" } : overview),
    );
    vi.stubGlobal("fetch", send);
    render(<LiveActions />);
    expect(await screen.findByText(/"expectText": "Sent"/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => {
      const approval = send.mock.calls.find(([url]) => url === "/v1/actions/a1/approve");
      expect(JSON.parse(String(approval?.[1]?.body))).toEqual({ digest: "d".repeat(64) });
    });
  });
  it("offers an always-visible emergency stop and labels its controls", async () => {
    vi.stubGlobal("fetch", async () => Response.json(overview));
    render(<LiveActions />);
    expect(await screen.findByRole("button", { name: "Stop all actions" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Web address" })).toBeTruthy();
  });
  it("turns plain step lines into typed steps", () => {
    expect(parseSteps('fill "#a b" Ada Lovelace\nclick #go\ngoto https://example.com')).toEqual([
      { action: "fill", selector: "#a b", value: "Ada Lovelace" },
      { action: "click", selector: "#go" },
      { action: "goto", url: "https://example.com" },
    ]);
  });
});

describe("automation studio screen", () => {
  it("lists a request waiting for a connection and lets it be reused or forgotten", async () => {
    const studio = {
      code: "ok",
      canWrite: true,
      stats: { completed: 0, failed: 0, open: 0 },
      templates: [],
      workflows: [],
      runs: [],
      gaps: [{ id: "g1", objective: "Add a calendar meeting", ready: true }],
    };
    const send = vi.fn(async (_url: string, init?: RequestInit) =>
      Response.json(init?.method ? { code: "ok" } : studio),
    );
    vi.stubGlobal("fetch", send);
    render(<LiveStudio />);
    expect(await screen.findByText("Ready to build")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use this request" }));
    const box = screen.getByLabelText("What would you like TRINITY to automate?");
    expect((box as HTMLTextAreaElement).value).toBe("Add a calendar meeting");
    fireEvent.click(screen.getByRole("button", { name: "Forget" }));
    await waitFor(() =>
      expect(send.mock.calls.some(([url]) => url === "/v1/studio/gaps/g1/delete")).toBe(true),
    );
  });
  it("shows an approval step's exact text and binds the decision to it", async () => {
    const studio = {
      code: "ok",
      canWrite: true,
      stats: { completed: 0, failed: 0, open: 1 },
      templates: [],
      workflows: [],
      runs: [
        {
          id: "r1",
          workflow_id: "w1",
          name: "Report",
          status: "waiting",
          created_at: "2026-12-28T00:00:00Z",
          pending_approvals: ["review"],
          state: { review: { status: "waiting", output: "Send this?", ref: "f".repeat(64) } },
        },
      ],
    };
    const send = vi.fn(async (_url: string, init?: RequestInit) =>
      Response.json(init?.method ? { code: "queued" } : studio),
    );
    vi.stubGlobal("fetch", send);
    render(<LiveStudio />);
    expect(await screen.findByText("Send this?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => {
      const call = send.mock.calls.find(([url]) => url === "/v1/studio/runs/r1/approve");
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        nodeId: "review",
        digest: "f".repeat(64),
      });
    });
  });
  it("does not render approval buttons for delegated effects or expired approvals", async () => {
    const studio = {
      code: "ok",
      canWrite: true,
      stats: { completed: 0, failed: 0, open: 1 },
      templates: [],
      workflows: [],
      runs: [
        {
          id: "r2",
          workflow_id: "w2",
          name: "Waiting",
          status: "waiting",
          created_at: "2026-12-28T00:00:00Z",
          pending_approvals: [],
          state: {
            action: { status: "waiting", ref: "child" },
            expired: { status: "waiting", ref: "f".repeat(64), output: "Expired" },
          },
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(studio)),
    );
    render(<LiveStudio />);
    expect(
      await screen.findByText(
        "Waiting for your approval or its result under Actions or Specialists.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByText("Expired")).toBeNull();
  });
});
