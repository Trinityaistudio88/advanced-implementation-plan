import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { toDocx, toPptx, toXlsx } from "../domain/office";

const parts = (file: Uint8Array) =>
  Object.fromEntries(Object.entries(unzipSync(file)).map(([k, v]) => [k, strFromU8(v)]));
/** Every part must parse, or the program opening the file rejects all of it. */
const wellFormed = (all: Record<string, string>) => {
  for (const [name, xml] of Object.entries(all)) {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    expect(doc.getElementsByTagName("parsererror"), name).toHaveLength(0);
  }
};

describe("Word export", () => {
  const all = parts(
    toDocx(
      "# Plan\n\nA **bold** [site](https://example.com) <b> & \u0001more\n\n3. three\n4. four\n\n- [x] done\n  - nested\n\n| a | b |\n|---|---|\n| 1 |\n\n```\nx < y\n```",
    ),
  );
  const body = all["word/document.xml"]!;
  it("writes parts that all parse", () => wellFormed(all));
  it("keeps structure and shows where links go", () => {
    expect(body).toContain('<w:pStyle w:val="Heading1"/>');
    expect(body).toContain("<w:b/>");
    expect(body).toContain(" (https://example.com)");
    expect(body).toContain("<w:tbl>");
    expect(body).toContain('<w:ilvl w:val="1"/>');
    expect(body).toContain("☒ ");
    expect(all["word/numbering.xml"]).toContain('<w:startOverride w:val="3"/>');
  });
  it("keeps markup as text", () => expect(body).toContain("&lt;b&gt;"));
  it("handles plain text and an empty document", () => {
    expect(parts(toDocx("# not a heading", true))["word/document.xml"]).toContain(
      "# not a heading",
    );
    wellFormed(parts(toDocx("")));
  });
});

describe("Excel export", () => {
  const all = parts(
    toXlsx([
      ["name", "n"],
      ['=HYPERLINK("x")', "12.5"],
      ["007", "1234567890123456789"],
    ]),
  );
  const sheet = all["xl/worksheets/sheet1.xml"]!;
  it("writes parts that all parse", () => wellFormed(all));
  it("never turns text into a formula", () => {
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain("=HYPERLINK(&quot;x&quot;)");
  });
  it("makes numbers only where no digit is lost", () => {
    expect(sheet).toContain('<c r="B2"><v>12.5</v></c>');
    expect(sheet).toContain(">007</t>");
    expect(sheet).toContain(">1234567890123456789</t>");
  });
  it("names columns past Z", () => {
    const wide = parts(toXlsx([Array.from({ length: 28 }, () => "x")]));
    expect(wide["xl/worksheets/sheet1.xml"]).toContain('r="AB1"');
  });
});

describe("slide export", () => {
  const items = Array.from({ length: 14 }, (_, i) => `- item ${i}`).join("\n");
  const all = parts(toPptx(`# Plan <1>\n\nIntro\n\n## Steps\n\n${items}\n\n---\n\n- a\n  - b`));
  const slide = (n: number) => all[`ppt/slides/slide${n}.xml`];
  it("writes parts that all parse", () => wellFormed(all));
  it("makes one slide per section and continues long ones", () => {
    expect(slide(1)).toContain("Plan &lt;1&gt;");
    expect(slide(2)).toContain("item 9");
    expect(slide(3)).toContain("Steps");
    expect(slide(3)).toContain("item 13");
    expect(slide(4)).toContain('lvl="1"');
    expect(slide(5)).toBeUndefined();
  });
  it("still opens when the document is empty", () => {
    expect(parts(toPptx(""))["ppt/slides/slide1.xml"]).toBeTruthy();
  });
});
