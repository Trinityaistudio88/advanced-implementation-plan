import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { parseCsv } from "@/domain/artifacts";
import { dependencyVersions } from "@/domain/capabilities/repository";
import { DocumentPreview } from "@/integrations/DocumentPreview";

describe("document preview", () => {
  it("reads quoted cells, doubled quotes and line breaks", () => {
    expect(parseCsv('a,b\r\n"1,5","say ""hi""\nbye"\n\n')).toEqual([
      ["a", "b"],
      ["1,5", 'say "hi"\nbye'],
    ]);
  });

  it("formats a document without running its markup or fetching anything", () => {
    const { container } = render(
      <DocumentPreview
        mime="text/markdown"
        content={
          "# Title\n\n<script>alert(1)</script>\n\n![track](https://x.test/p.png) [go](javascript:alert(1))"
        }
      />,
    );
    fireEvent.click(screen.getByText("Preview"));
    expect(container.querySelector("h1")?.textContent).toBe("Title");
    expect(container.querySelector("script, img")).toBeNull();
    expect(container.querySelector("a")?.getAttribute("href")).toBeFalsy();
  });
});

describe("repository dependency versions", () => {
  it("takes the lowest accepted version and counts what cannot be read", () => {
    expect(
      dependencyVersions({
        dependencies: { a: "^1.2.3", b: ">=2.0.0 <3", c: "workspace:*", d: "*" },
      }),
    ).toEqual({
      checked: [
        { name: "a", version: "1.2.3" },
        { name: "b", version: "2.0.0" },
      ],
      skipped: 2,
    });
  });
});
