import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveAutomation } from "@/integrations/LiveAutomation";

afterEach(() => vi.unstubAllGlobals());

describe("screens newer than the backend", () => {
  it("keeps the inbox working when preferences are not served yet", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          code: "ok",
          schedules: [],
          runs: [],
          canSchedule: false,
          notifications: [{ id: "n", title: "Old notice", body: "b", read_at: null }],
        }),
      ),
    );
    render(<LiveAutomation />);
    expect(await screen.findByText("Old notice")).toBeInTheDocument();
    expect(screen.queryByText("Quiet hours and daily digest")).not.toBeInTheDocument();
  });
});
