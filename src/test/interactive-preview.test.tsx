import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InteractiveArtifactPreview } from "@/integrations/InteractiveArtifactPreview";
import { INTERACTIVE_FORMAT } from "@/domain/interactive-artifact";
afterEach(cleanup);
it("only applies checklist changes after an explicit button click", () => {
  const apply = vi.fn();
  const artifact = {
    format: INTERACTIVE_FORMAT as typeof INTERACTIVE_FORMAT,
    title: "Review",
    kind: "checklist" as const,
    items: [{ label: "Ready", checked: false }],
  };
  render(<InteractiveArtifactPreview artifact={artifact} onApply={apply} />);
  const button = screen.getByRole("button", {
    name: "Apply changes to document draft",
  }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Ready" }));
  expect(apply).not.toHaveBeenCalled();
  expect(button.disabled).toBe(false);
  fireEvent.click(button);
  expect(JSON.parse(apply.mock.calls[0]?.[0]).items).toEqual([{ label: "Ready", checked: true }]);
  expect(artifact.items[0]?.checked).toBe(false);
});
