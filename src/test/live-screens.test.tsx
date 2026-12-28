import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseSteps } from "../domain/actions/registry";
import { LiveActions } from "../integrations/LiveActions";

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
