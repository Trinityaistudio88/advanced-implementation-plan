/** Word and Excel files from the text documents the assistant already stores. An office file is a
 * zip of XML parts; only the parts needed to open one are written. */
import { strToU8, zipSync } from "fflate";
import type { PhrasingContent, RootContent, Table } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

export const OFFICE_TYPES = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
} as const;

/** Excel refuses a longer cell. */
const CELL_LIMIT = 32_767;

// XML 1.0 forbids most control characters; one of them would make the whole file unreadable.
const esc = (v: string) =>
  v
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rels = (list: [type: string, target: string][]) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(
      ([type, target], i) =>
        `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`,
    )
    .join("")}</Relationships>`;

function pack(
  main: string,
  parts: Record<string, [xml: string, type: string]>,
  own: string,
  links: Record<string, string> = {},
) {
  const types = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(
    parts,
  )
    .map(
      ([path, [, type]]) =>
        `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`,
    )
    .join("")}</Types>`;
  const [folder, file] = main.split("/") as [string, string];
  return zipSync({
    "[Content_Types].xml": strToU8(types),
    "_rels/.rels": strToU8(rels([["officeDocument", main]])),
    [`${folder}/_rels/${file}.rels`]: strToU8(own),
    ...Object.fromEntries(Object.entries(links).map(([path, xml]) => [path, strToU8(xml)])),
    ...Object.fromEntries(Object.entries(parts).map(([path, [xml]]) => [path, strToU8(xml)])),
  });
}

/* Word */

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

interface Style {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
}

function run(text: string, s: Style) {
  const props =
    (s.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' : "") +
    (s.bold ? "<w:b/>" : "") +
    (s.italic ? "<w:i/>" : "") +
    (s.strike ? "<w:strike/>" : "");
  const body = text
    .split("\n")
    .map((line) => `<w:t xml:space="preserve">${esc(line)}</w:t>`)
    .join("<w:br/>");
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${body}</w:r>`;
}

function inline(nodes: PhrasingContent[], s: Style = {}): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case "text":
          // A soft line break in Markdown reads as a space.
          return run(n.value.replace(/\n/g, " "), s);
        case "strong":
          return inline(n.children, { ...s, bold: true });
        case "emphasis":
          return inline(n.children, { ...s, italic: true });
        case "delete":
          return inline(n.children, { ...s, strike: true });
        case "inlineCode":
          return run(n.value, { ...s, code: true });
        case "break":
          return "<w:r><w:br/></w:r>";
        case "link": {
          // The address is written out, so nothing hides behind the words.
          const shown = JSON.stringify(n.children).includes(JSON.stringify(n.url));
          return inline(n.children, s) + (shown ? "" : run(` (${n.url})`, s));
        }
        case "image":
          return run(`[${n.alt ?? ""}]`, s);
        case "html":
          return run(n.value, s);
        default:
          return "";
      }
    })
    .join("");
}

const paragraph = (runs: string, props = "") =>
  `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${runs}</w:p>`;
const styled = (name: string) => `<w:pStyle w:val="${name}"/>`;

function table(node: Table) {
  const columns = Math.max(1, ...node.children.map((r) => r.children.length));
  const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:color="999999"/>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${[
    "top",
    "left",
    "bottom",
    "right",
    "insideH",
    "insideV",
  ]
    .map(border)
    .join(
      "",
    )}</w:tblBorders></w:tblPr><w:tblGrid>${"<w:gridCol/>".repeat(columns)}</w:tblGrid>${node.children
    .map(
      (row, i) =>
        `<w:tr>${Array.from({ length: columns }, (_, c) => `<w:tc>${paragraph(inline(row.children[c]?.children ?? [], { bold: i === 0 }))}</w:tc>`).join("")}</w:tr>`,
    )
    .join("")}</w:tbl>${paragraph("")}`;
}

/** Word numbers each list by an instance id; a new ordered list needs its own to start again. */
function blocks(nodes: RootContent[], lists: number[], depth = 0, quote = false): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case "heading":
          return paragraph(inline(n.children), styled(`Heading${Math.min(n.depth, 3)}`));
        case "paragraph":
          return paragraph(inline(n.children), quote ? styled("Quote") : "");
        case "blockquote":
          return blocks(n.children, lists, depth, true);
        case "code":
          return paragraph(run(n.value, { code: true }), styled("Code"));
        case "thematicBreak":
          return paragraph(
            "",
            '<w:pBdr><w:bottom w:val="single" w:sz="6" w:color="999999"/></w:pBdr>',
          );
        case "table":
          return table(n);
        case "html":
          return paragraph(run(n.value, {}));
        case "list": {
          const id = n.ordered ? lists.push(n.start ?? 1) + 1 : 1;
          const level = Math.min(depth, 8);
          return n.children
            .map((item) => {
              const [first, ...rest] = item.children;
              const box = item.checked == null ? "" : run(item.checked ? "☒ " : "☐ ", {});
              const lead =
                first?.type === "paragraph"
                  ? paragraph(
                      box + inline(first.children),
                      `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`,
                    )
                  : "";
              return lead + blocks(lead ? rest : item.children, lists, depth + 1, quote);
            })
            .join("");
        }
        default:
          return "";
      }
    })
    .join("");
}

function numbering(starts: number[]) {
  const levels = (format: "bullet" | "decimal") =>
    Array.from(
      { length: 9 },
      (_, i) =>
        `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${format === "bullet" ? "•" : `%${i + 1}.`}"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`,
    ).join("");
  return `${HEAD}<w:numbering ${W}><w:abstractNum w:abstractNumId="0">${levels("bullet")}</w:abstractNum><w:abstractNum w:abstractNumId="1">${levels("decimal")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${starts
    .map(
      (start, i) =>
        `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/>${Array.from({ length: 9 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="${l ? 1 : start}"/></w:lvlOverride>`).join("")}</w:num>`,
    )
    .join("")}</w:numbering>`;
}

function styles() {
  const style = (id: string, name: string, run: string, para = "") =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr>${para}</w:pPr><w:rPr>${run}</w:rPr></w:style>`;
  const heading = (level: number, size: number) =>
    style(
      `Heading${level}`,
      `heading ${level}`,
      `<w:b/><w:sz w:val="${size}"/>`,
      `<w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${level - 1}"/>`,
    );
  return `${HEAD}<w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:sz w:val="22"/></w:rPr></w:style>${heading(1, 32)}${heading(2, 28)}${heading(3, 24)}${style("Quote", "Quote", "<w:i/>", '<w:ind w:left="720"/>')}${style("Code", "Code", '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/>')}</w:styles>`;
}

/** Markdown (or plain text) as a Word document. */
export function toDocx(content: string, plain = false): Uint8Array {
  const lists: number[] = [];
  const body = plain
    ? content
        .split(/\r?\n/)
        .map((line) => paragraph(run(line, {})))
        .join("")
    : blocks(unified().use(remarkParse).use(remarkGfm).parse(content).children, lists);
  return pack(
    "word/document.xml",
    {
      "word/document.xml": [
        `${HEAD}<w:document ${W}><w:body>${body || paragraph("")}</w:body></w:document>`,
        "wordprocessingml.document.main",
      ],
      "word/styles.xml": [styles(), "wordprocessingml.styles"],
      "word/numbering.xml": [numbering(lists), "wordprocessingml.numbering"],
    },
    rels([
      ["styles", "styles.xml"],
      ["numbering", "numbering.xml"],
    ]),
  );
}

/* Excel */

const column = (i: number): string =>
  (i >= 26 ? column(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

/** Only values that survive a round trip become numbers: "007" and long ids stay text. */
const isNumber = (v: string) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && String(Number(v)) === v;

/** Rows as a one-sheet workbook. Text is stored as text, so a cell starting with "=" is never
 * run as a formula. The first row is shown in bold. */
export function toXlsx(rows: string[][]): Uint8Array {
  const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const data = rows
    .map(
      (row, r) =>
        `<row r="${r + 1}">${row
          .map((value, c) => {
            const at = `r="${column(c)}${r + 1}"${r === 0 ? ' s="1"' : ""}`;
            return isNumber(value)
              ? `<c ${at}><v>${value}</v></c>`
              : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(value.slice(0, CELL_LIMIT))}</t></is></c>`;
          })
          .join("")}</row>`,
    )
    .join("");
  return pack(
    "xl/workbook.xml",
    {
      "xl/workbook.xml": [
        `${HEAD}<workbook ${S} xmlns:r="${REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        "spreadsheetml.sheet.main",
      ],
      "xl/worksheets/sheet1.xml": [
        `${HEAD}<worksheet ${S}><sheetData>${data}</sheetData></worksheet>`,
        "spreadsheetml.worksheet",
      ],
      "xl/styles.xml": [
        `${HEAD}<styleSheet ${S}><fonts count="2"><font/><font><b/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
        "spreadsheetml.styles",
      ],
    },
    rels([
      ["worksheet", "worksheets/sheet1.xml"],
      ["styles", "styles.xml"],
    ]),
  );
}

/* PowerPoint */

const P =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
/** What fits on one slide at the sizes used here; more continues on the next. */
const SLIDE_LINES = 10;
const LINE_CHARS = 70;

interface Line {
  text: string;
  level: number;
}
interface Slide {
  title: string;
  lines: Line[];
}

const words = (node: unknown): string => {
  const n = node as { value?: string; alt?: string; type?: string; children?: unknown[] };
  if (n.type === "break") return " ";
  return n.value ?? n.alt ?? (n.children ?? []).map(words).join("");
};

function lines(node: RootContent, level = 0): Line[] {
  switch (node.type) {
    case "list":
      return node.children.flatMap((item) =>
        item.children.flatMap((child) => lines(child, child.type === "list" ? level + 1 : level)),
      );
    case "blockquote":
      return node.children.flatMap((child) => lines(child, level));
    case "table":
      return node.children.map((row) => ({ text: row.children.map(words).join(" | "), level }));
    case "code":
      return node.value.split("\n").map((text) => ({ text, level }));
    default:
      return [{ text: words(node).replace(/\n/g, " "), level }];
  }
}

/** A heading of level one or two, or a rule, starts a slide. */
function slides(content: string): Slide[] {
  const out: Slide[] = [];
  let current: Slide = { title: "", lines: [] };
  const push = () => {
    if (current.title || current.lines.length) out.push(current);
  };
  for (const node of unified().use(remarkParse).use(remarkGfm).parse(content).children) {
    if ((node.type === "heading" && node.depth <= 2) || node.type === "thematicBreak") {
      push();
      current = { title: node.type === "heading" ? words(node) : "", lines: [] };
    } else current.lines.push(...lines(node));
  }
  push();
  return out.flatMap((slide) => {
    const pages: Line[][] = [[]];
    let used = 0;
    for (const line of slide.lines) {
      const height = Math.max(1, Math.ceil(line.text.length / LINE_CHARS));
      if (used && used + height > SLIDE_LINES) {
        pages.push([]);
        used = 0;
      }
      pages[pages.length - 1]!.push(line);
      used += height;
    }
    return pages.map((page) => ({ title: slide.title, lines: page }));
  });
}

const tree = (shapes: string) =>
  `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`;

function shape(id: number, kind: "title" | "body", y: number, height: number, text: string) {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${kind}"/><p:cNvSpPr/><p:nvPr><p:ph type="${kind}"${kind === "body" ? ' idx="1"' : ""}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="${y}"/><a:ext cx="8229600" cy="${height}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>${text}</p:txBody></p:sp>`;
}

const textLine = (text: string, size: number, props = "") =>
  `<a:p>${props}<a:r><a:rPr lang="en-US" sz="${size}"/><a:t>${esc(text)}</a:t></a:r></a:p>`;

function theme() {
  const color = (name: string, value: string) =>
    `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
  const colors = [
    ["dk1", "000000"],
    ["lt1", "FFFFFF"],
    ["dk2", "1F2937"],
    ["lt2", "F3F4F6"],
    ["accent1", "2563EB"],
    ["accent2", "059669"],
    ["accent3", "D97706"],
    ["accent4", "DC2626"],
    ["accent5", "7C3AED"],
    ["accent6", "0891B2"],
    ["hlink", "2563EB"],
    ["folHlink", "7C3AED"],
  ]
    .map(([name, value]) => color(name!, value!))
    .join("");
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const three = (one: string) => one.repeat(3);
  return `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Plain"><a:themeElements><a:clrScheme name="Plain">${colors}</a:clrScheme><a:fontScheme name="Plain"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${three(fill)}</a:fillStyleLst><a:lnStyleLst>${three(`<a:ln w="9525">${fill}</a:ln>`)}</a:lnStyleLst><a:effectStyleLst>${three("<a:effectStyle><a:effectLst/></a:effectStyle>")}</a:effectStyleLst><a:bgFillStyleLst>${three(fill)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

/** Markdown as a slide deck: one slide per section, plain layout. */
export function toPptx(content: string): Uint8Array {
  const deck = slides(content);
  if (!deck.length) deck.push({ title: "", lines: [] });
  const layoutLink = rels([["slideLayout", "../slideLayouts/slideLayout1.xml"]]);
  const parts: Record<string, [string, string]> = {};
  const links: Record<string, string> = {
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels([
      ["slideLayout", "../slideLayouts/slideLayout1.xml"],
      ["theme", "../theme/theme1.xml"],
    ]),
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels([
      ["slideMaster", "../slideMasters/slideMaster1.xml"],
    ]),
  };
  deck.forEach((slide, i) => {
    const body = slide.lines
      .map((l) => {
        const level = Math.min(l.level, 4);
        return textLine(
          l.text,
          2000 - level * 200,
          `<a:pPr marL="${342900 * (level + 1)}" lvl="${level}" indent="-342900"><a:buChar char="•"/></a:pPr>`,
        );
      })
      .join("");
    parts[`ppt/slides/slide${i + 1}.xml`] = [
      `${HEAD}<p:sld ${P}>${tree(
        shape(2, "title", 274638, 1143000, textLine(slide.title, 3200)) +
          shape(3, "body", 1600200, 4525963, body || "<a:p/>"),
      )}</p:sld>`,
      "presentationml.slide",
    ];
    links[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = layoutLink;
  });
  const ids = deck.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("");
  parts["ppt/presentation.xml"] = [
    `${HEAD}<p:presentation ${P} xmlns:r="${REL}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    "presentationml.presentation.main",
  ];
  parts["ppt/slideMasters/slideMaster1.xml"] = [
    `${HEAD}<p:sldMaster ${P} xmlns:r="${REL}">${tree("")}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    "presentationml.slideMaster",
  ];
  parts["ppt/slideLayouts/slideLayout1.xml"] = [
    `${HEAD}<p:sldLayout ${P} type="obj">${tree("")}</p:sldLayout>`,
    "presentationml.slideLayout",
  ];
  parts["ppt/theme/theme1.xml"] = [theme(), "theme"];
  return pack(
    "ppt/presentation.xml",
    parts,
    rels([
      ["slideMaster", "slideMasters/slideMaster1.xml"],
      ...deck.map((_, i): [string, string] => ["slide", `slides/slide${i + 1}.xml`]),
    ]),
    links,
  );
}
