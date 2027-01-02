import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoot } from "@/shell/AppRoot";

const navigate = vi.fn();
let pathname = "/get";
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useRouterState: () => pathname,
}));
vi.mock("@/integrations/live/adapter", () => ({ connectLive: () => Promise.resolve() }));
vi.mock("@/shell/AppShell", () => ({ AppShell: () => null, Wordmark: () => null }));
vi.mock("@/shell/DemoPanel", () => ({ DemoPanel: () => null }));
vi.mock("@/commands/CommandPreview", () => ({ CommandPreview: () => null }));
vi.mock("@/licensing/UpgradeDialog", () => ({ UpgradeDialog: () => null }));
vi.mock("@/personalization/Calibration", () => ({ CalibrationSheet: () => null }));

afterEach(() => {
  cleanup();
  navigate.mockClear();
});

describe("shareable install link", () => {
  it("shows a first-time visitor the page instead of onboarding", async () => {
    pathname = "/get";
    render(<AppRoot>install steps</AppRoot>);
    await Promise.resolve();
    expect(screen.getByText("install steps")).toBeVisible();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("still sends a first-time visitor elsewhere to onboarding", async () => {
    pathname = "/install";
    render(<AppRoot>page</AppRoot>);
    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: "/welcome", replace: true }),
    );
  });
});
