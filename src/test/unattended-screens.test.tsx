import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveCommand } from "@/integrations/LiveCommand";

afterEach(() => vi.unstubAllGlobals());

const item = { node_id: "pr", digest: "d", shown: '{"path":"a.ts"}' };

describe("decisions from the Command Center", () => {
  it("shows the exact values, approves that digest and never one-taps a high risk", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        code: "ok",
        paused: false,
        runs: { running: 0, waiting: 1, failed: 0, completed: 0 },
        automations: 1,
        authorizations: 0,
        objectives: [],
        attention: [
          { ...item, kind: "approval", id: "run", title: "Fix", risk: 3 },
          { ...item, kind: "action", id: "act", title: "Delete", risk: 4 },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetch);
    // jsdom has no canvas; the orb then draws nothing.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    render(<LiveCommand />);
    expect(await screen.findAllByText('{"path":"a.ts"}')).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Approve" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(fetch.mock.calls.map((c) => c[0])).toContain("/v1/studio/runs/run/approve"),
    );
    const sent = fetch.mock.calls.find((c) => c[0] === "/v1/studio/runs/run/approve")![1]!;
    expect(JSON.parse(sent.body as string)).toEqual({ nodeId: "pr", digest: "d" });
  });
});
