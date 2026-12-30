import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LiveStudio } from "@/integrations/LiveStudio";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("requires explicit model consent for screenshots, clears consent and frames when demonstration is switched off", async () => {
  vi.stubGlobal(
    "URL",
    Object.assign(class extends URL {}, {
      createObjectURL: vi.fn(() => "blob:fixture"),
      revokeObjectURL: vi.fn(),
    }),
  );
  const studio = {
    code: "ok",
    canWrite: true,
    stats: { completed: 0, failed: 0, open: 0 },
    templates: [],
    workflows: [],
    runs: [],
    gaps: [],
  };
  const send = vi.fn(async () => Response.json(studio));
  vi.stubGlobal("fetch", send);
  render(<LiveStudio />);
  const objective = await screen.findByLabelText("What would you like TRINITY to automate?");
  fireEvent.change(objective, { target: { value: "Organize my documents" } });
  const demonstration = screen.getByRole("checkbox", { name: "These are steps I did myself" });
  fireEvent.click(demonstration);
  const screenshot = screen.getByLabelText("Screenshots of the steps");
  fireEvent.change(screenshot, {
    target: { files: [new File(["image"], "step.png", { type: "image/png" })] },
  });
  const draft = screen.getByRole("button", { name: "Draft with AI" }) as HTMLButtonElement;
  expect(draft.disabled).toBe(true);
  const consent = screen.getByRole("checkbox", { name: /I reviewed these screenshots/ });
  fireEvent.click(consent);
  expect(draft.disabled).toBe(false);
  fireEvent.click(demonstration);
  fireEvent.click(demonstration);
  expect(screen.queryByRole("checkbox", { name: /I reviewed these screenshots/ })).toBeNull();
  expect(screen.getByText("0 of 4 screenshots")).toBeTruthy();
  expect(draft.disabled).toBe(false);
});
