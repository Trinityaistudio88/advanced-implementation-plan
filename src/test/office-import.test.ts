import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { importArtifact, importableArtifact } from "@/domain/artifact-import";
import { toDocx, toXlsx } from "@/domain/office";
import { fromDocx, fromXlsx } from "@/domain/office-import";

const zip = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])));

const book = (sheet: string, extra: Record<string, string> = {}, pr = "") =>
  zip({
    "xl/workbook.xml": `<x:workbook xmlns:x="m" xmlns:r="r">${pr}<x:sheets><x:sheet name="Old" sheetId="1" state="hidden" r:id="rId1"/><x:sheet name="Sales" sheetId="2" r:id="rId2"/></x:sheets></x:workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData/></worksheet>`,
    "xl/worksheets/sheet2.xml": `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
    ...extra,
  });

describe("Word import", () => {
  it("keeps headings, lists, tables and literal characters from our own export", () => {
    const source =
      "# Plan\n\nPrice is 5 \\* 3 for user_name.\n\n- one\n- two\n\n1. first\n2. second\n\n| a | b |\n| --- | --- |\n| 1 \\| x | 2 |";
    expect(fromDocx(toDocx(source))).toBe(
      "# Plan\n\nPrice is 5 \\* 3 for user_name.\n\n- one\n- two\n1. first\n1. second\n\n| a | b |\n| --- | --- |\n| 1 \\| x | 2 |",
    );
  });
  it("finds lists that come from the paragraph style", () => {
    const doc = zip({
      "word/document.xml": `<w:document><w:body><w:p><w:pPr><w:pStyle w:val="ListNumber"/></w:pPr><w:r><w:t>One</w:t></w:r></w:p></w:body></w:document>`,
      "word/styles.xml": `<w:styles><w:style w:styleId="ListNumber"><w:pPr><w:numPr><w:numId w:val="5"/></w:numPr></w:pPr></w:style></w:styles>`,
      "word/numbering.xml": `<w:numbering><w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="2"/></w:num></w:numbering>`,
    });
    expect(fromDocx(doc)).toBe("1. One");
  });
  it("ignores deleted text, field codes and the duplicate copy of a text box", () => {
    const doc = zip({
      "word/document.xml": `<w:document><w:body><w:p><w:r><w:t xml:space="preserve">Kept &amp; </w:t><w:delText>gone</w:delText><w:instrText>HYPERLINK x</w:instrText></w:r><mc:AlternateContent><mc:Choice><w:r><w:t>box</w:t></w:r></mc:Choice><mc:Fallback><w:r><w:t>box</w:t></w:r></mc:Fallback></mc:AlternateContent></w:p></w:body></w:document>`,
    });
    expect(fromDocx(doc)).toBe("Kept & box");
  });
  it("refuses files that are not Word documents or that unpack too large", () => {
    expect(() => fromDocx(strToU8("plain text"))).toThrow("invalid_file");
    expect(() => fromDocx(zip({ "other.xml": "<a/>" }))).toThrow("invalid_file");
    expect(() => fromDocx(zip({ "word/document.xml": " ".repeat(7_000_000) }))).toThrow(
      "too_large",
    );
  });
});

describe("Excel import", () => {
  it("round-trips our own export", () => {
    const rows = [
      ["name", "qty"],
      ["a, b", "3"],
      ['say "hi"', "007"],
    ];
    expect(fromXlsx(toXlsx(rows)).csv).toBe('name,qty\n"a, b",3\n"say ""hi""",007');
  });
  it("reads shared text, dates, booleans, gaps and formula results from the first visible sheet", () => {
    const result = fromXlsx(
      book(
        `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="3"><c r="A3" s="1"><v>46022</v></c><c r="B3" t="b"><v>1</v></c><c r="C3"><f>1+1</f><v>2</v></c></row><row r="4"><c r="A4" s="2"><v>0.5</v></c><c r="B4" t="inlineStr"><is><t>=cmd()</t></is></c></row>`,
        {
          "xl/sharedStrings.xml": `<sst><si><r><t>Da</t></r><r><t>te</t></r></si><si><t>Total</t><rPh><t>x</t></rPh></si></sst>`,
          "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="hh:mm"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
        },
      ),
    );
    expect(result).toEqual({
      csv: "Date,,Total\n,,\n2025-12-31,TRUE,2\n12:00,'=cmd(),",
      sheet: "Sales",
      sheets: 2,
    });
  });
  it("refuses sheets beyond the size limits instead of cutting them short", () => {
    expect(() => fromXlsx(book(`<row r="20000"><c r="A20000"><v>1</v></c></row>`))).toThrow(
      "too_large",
    );
    expect(() => fromXlsx(book(`<row r="1"><c r="ZZ1"><v>1</v></c></row>`))).toThrow("too_large");
  });
});

describe("importing into a document", () => {
  it("turns office files into the stored text types", () => {
    expect(importArtifact("Q4 report.docx", toDocx("# Hi"))).toMatchObject({
      name: "Q4 report",
      mime: "text/markdown",
      content: "# Hi",
    });
    expect(importArtifact("list.XLSX", toXlsx([["a"]]))).toMatchObject({
      mime: "text/csv",
      content: "a",
    });
    expect(importableArtifact("big.docx", 2_000_001)).toBe(false);
    expect(importableArtifact("big.docx", 500_000)).toBe(true);
    expect(importableArtifact("big.txt", 500_000)).toBe(false);
    expect(importableArtifact("old.doc", 10)).toBe(false);
  });
});
