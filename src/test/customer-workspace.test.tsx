import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accessEmail, workspaceView, WORKSPACE_VIEWS } from "@/domain/customer-workspace";
import { LiveAccess } from "@/integrations/LiveAccess";
import { WorkspaceNavigation } from "@/integrations/WorkspaceNavigation";
import { es } from "@/i18n/es";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("customer workspace", () => {
  it("validates navigation and purchase email without accepting arbitrary input", () => {
    expect(WORKSPACE_VIEWS.map(workspaceView)).toEqual(WORKSPACE_VIEWS);
    for (const invalid of [null, "", {}, ["overview"], "constructor", "__proto__"])
      expect(workspaceView(invalid)).toBeUndefined();
    expect(accessEmail(" buyer@example.com ")).toBe("buyer@example.com");
    expect(accessEmail("not-an-email")).toBeNull();
  });
  it("offers seven translated sections and selects the requested view", () => {
    const select = vi.fn();
    render(<WorkspaceNavigation view="overview" onSelect={select} />);
    expect(screen.getAllByRole("button")).toHaveLength(7);
    expect(screen.getByRole("button", { name: "Overview" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Memory and artifacts" }));
    expect(select).toHaveBeenCalledWith("library");
    expect(es["Memory and artifacts"]).toBeTruthy();
  });
});

describe("real access", () => {
  it("requests a code and only authenticates after the server consumes it", async () => {
    const send = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ code: "ok" }));
    vi.stubGlobal("fetch", send);
    const authenticated = vi.fn(async () => {});
    render(<LiveAccess onAuthenticated={authenticated} />);
    fireEvent.click(screen.getByRole("button", { name: "Lost your key? Sign in with email" }));
    const request = screen.getByRole("button", { name: "Request access code" });
    expect((request as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "buyer@example.com" } });
    fireEvent.click(request);
    expect(await screen.findByText(/If your email is eligible/)).toBeTruthy();
    expect(authenticated).not.toHaveBeenCalled();
    expect(send.mock.calls[0]?.[0]).toBe("/v1/auth/request");
    expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
      email: "buyer@example.com",
    });
    fireEvent.change(screen.getByLabelText("Access code"), { target: { value: "test-code" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(authenticated).toHaveBeenCalledOnce());
    expect(send.mock.calls[1]?.[0]).toBe("/v1/auth/consume");
  });
  it("does not claim success for rejected or expired codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ code: "invalid_token" }, { status: 401 })),
    );
    const authenticated = vi.fn(async () => {});
    render(<LiveAccess onAuthenticated={authenticated} />);
    fireEvent.click(screen.getByRole("button", { name: "Lost your key? Sign in with email" }));
    fireEvent.click(screen.getByRole("button", { name: "I already have an access code" }));
    fireEvent.change(screen.getByLabelText("Access code"), { target: { value: "expired" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(authenticated).not.toHaveBeenCalled();
  });
  it("says when the site has no server instead of blaming the customer's details", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ code: "backend_not_configured" }, { status: 503 })),
    );
    render(<LiveAccess onAuthenticated={vi.fn(async () => {})} />);
    fireEvent.click(screen.getByRole("button", { name: "Lost your key? Sign in with email" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "buyer@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Request access code" }));
    expect((await screen.findByRole("alert")).textContent).toContain("not set up on this site");
  });
});
