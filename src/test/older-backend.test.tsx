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
          notifications: [
            { id: "n", scope: "personal", title: "Old notice", body: "b", read_at: null },
            { id: "b", scope: "business", title: "Other context", body: "private", read_at: null },
            { id: "u", title: "Unknown scope", body: "private", read_at: null },
          ],
        }),
      ),
    );
    render(<LiveAutomation />);
    expect(await screen.findByText("Old notice")).toBeInTheDocument();
    expect(screen.queryByText("Quiet hours and daily digest")).not.toBeInTheDocument();
    expect(screen.queryByText("Other context")).not.toBeInTheDocument();
    expect(screen.queryByText("Unknown scope")).not.toBeInTheDocument();
  });
});
