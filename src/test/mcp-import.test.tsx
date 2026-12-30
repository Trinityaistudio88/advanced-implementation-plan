import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { McpImportWizard } from "@/integrations/McpImportWizard";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const config = JSON.stringify({
  mcpServers: {
    Alpha: { url: "https://alpha.example.com/mcp", headers: { Authorization: "Bearer secret-a" } },
    Beta: { url: "https://beta.example.com/mcp" },
    Gamma: { url: "https://gamma.example.com/mcp" },
  },
});
it("reviews locally, hides tokens, saves only selected servers and never auto-discovers", async () => {
  const send = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({ code: "pending", id: "fixture" }),
  );
  vi.stubGlobal("fetch", send);
  render(<McpImportWizard onChanged={async () => {}} />);
  fireEvent.change(screen.getByLabelText("MCP configuration JSON"), { target: { value: config } });
  fireEvent.click(screen.getByRole("button", { name: "Review connections" }));
  expect(send).not.toHaveBeenCalled();
  expect(screen.queryByText("secret-a")).toBeNull();
  expect(screen.getByText("Bearer token supplied (hidden)")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: /Beta/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Gamma/ }));
  fireEvent.click(screen.getByRole("button", { name: /Save selected connections/ }));
  await screen.findByText(/Saved — discovery pending/);
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[0]).toBe("/v1/actions/connections");
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toMatchObject({
    name: "Alpha",
    token: "secret-a",
    importReview: true,
  });
});
it("stops after an uncertain save and does not resubmit or claim success", async () => {
  const send = vi.fn(async () => {
    throw Error("network");
  });
  vi.stubGlobal("fetch", send);
  render(<McpImportWizard onChanged={async () => {}} />);
  fireEvent.change(screen.getByLabelText("MCP configuration JSON"), { target: { value: config } });
  fireEvent.click(screen.getByRole("button", { name: "Review connections" }));
  fireEvent.click(screen.getByRole("button", { name: /Save selected connections/ }));
  await screen.findByText(/Not confirmed/);
  expect(screen.getAllByText(/Not attempted/)).toHaveLength(2);
  expect(send).toHaveBeenCalledOnce();
  expect(screen.queryByText(/Saved — discovery pending/)).toBeNull();
});
