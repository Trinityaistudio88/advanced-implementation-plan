/** Reads the words and values out of Word and Excel files. Styling, pictures, macros and links are
 * never read, and nothing in the file is run or fetched. */
import { strFromU8, unzipSync, type Unzipped } from "fflate";

export const OFFICE_BYTE_LIMIT = 2_000_000;
/** One part, and all parts read together, after unpacking. Stops a small file that expands hugely. */
const PART_LIMIT = 6_000_000;
const UNPACKED_LIMIT = 12_000_000;
const ROW_LIMIT = 10_000;
const COLUMN_LIMIT = 200;

export type OfficeFailure = "invalid_file" | "too_large";
const fail = (why: OfficeFailure): never => {
  throw new Error(why);
};

function open(bytes: Uint8Array, wanted: RegExp): Unzipped {
  let total = 0;
  try {
    return unzipSync(bytes, {
      filter: (file) => {
        if (!wanted.test(file.name)) return false;
        total += file.originalSize;
        if (file.originalSize > PART_LIMIT || total > UNPACKED_LIMIT) fail("too_large");
        return true;
      },
    });
  } catch (error) {
    return fail((error as Error).message === "too_large" ? "too_large" : "invalid_file");
  }
}

interface Tag {
  name: string;
  attrs: Record<string, string>;
  close: boolean;
  empty: boolean;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (value: string) =>
  value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole;
    const point = Number(code[1] === "x" ? "0" + code.slice(1) : code.slice(1));
    return point <= 0x10ffff ? String.fromCodePoint(point) : "";
  });

/** Walks tags and text in order. Namespace prefixes differ between producers, so they are dropped. */
function walk(part: Uint8Array | undefined, tag: (t: Tag) => void, text?: (v: string) => void) {
  if (!part) return;
  const xml = strFromU8(part);
  for (const [token] of xml.matchAll(/<(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/g)) {
    if (token[0] !== "<") {
      text?.(decode(token));
      continue;
    }
    const head = /^<(\/?)([^\s/>?!]+)/.exec(token);
    if (!head) continue;
    const attrs: Record<string, string> = {};
    for (const [, key, double, single] of token.matchAll(
      /\s([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
    ))
      // "r:id" and "id" are different attributes, so only the word prefix "w:" style is dropped.
      attrs[key!.startsWith("r:") ? key! : key!.replace(/^[^:]+:/, "")] = decode(
        double ?? single ?? "",
      );
    tag({
      name: head[2]!.replace(/^[^:]+:/, ""),
      attrs,
      close: head[1] === "/",
      empty: token.endsWith("/>"),
    });
  }
}

/* Word */

/** Which list ids number their items; the rest are bullets. */
function numberedLists(part: Uint8Array | undefined) {
  const format = new Map<string, string>();
  const numbered = new Set<string>();
  let abstract = "";
  let level = "";
  let num = "";
  walk(part, ({ name, attrs, close }) => {
    if (close) {
      if (name === "num") num = "";
    } else if (name === "abstractNum") abstract = attrs["abstractNumId"] ?? "";
    else if (name === "lvl") level = attrs["ilvl"] ?? "";
    else if (name === "numFmt" && level === "0") format.set(abstract, attrs["val"] ?? "");
    else if (name === "num") num = attrs["numId"] ?? "";
    else if (name === "abstractNumId" && num) {
      const kind = format.get(attrs["val"] ?? "");
      if (kind && kind !== "bullet" && kind !== "none") numbered.add(num);
    }
  });
  return numbered;
}

/** Some programs put the list on the paragraph style instead of on the paragraph. */
function styleLists(part: Uint8Array | undefined) {
  const lists = new Map<string, { id: string; level: number }>();
  let style = "";
  let level = 0;
  walk(part, ({ name, attrs, close }) => {
    if (name === "style") {
      style = close ? "" : (attrs["styleId"] ?? "");
      level = 0;
    } else if (close || !style) return;
    else if (name === "ilvl") level = Math.min(Number(attrs["val"]) || 0, 8);
    else if (name === "numId" && attrs["val"] !== "0")
      lists.set(style, { id: attrs["val"] ?? "", level });
  });
  return lists;
}

/** Characters that would change meaning in Markdown are kept as written. */
const literal = (text: string) =>
  text
    .replace(/[\\`*[\]<]/g, "\\$&")
    .replace(/(^|[^\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, (m) => m.replace("_", "\\_"))
    .replace(/^(\s*)(#{1,6}\s|>|[-+]\s)/gm, "$1\\$2")
    .replace(/^(\s*\d+)([.)]\s)/gm, "$1\\$2");

export function fromDocx(bytes: Uint8Array): string {
  const parts = open(bytes, /^word\/(document|numbering|styles)\.xml$/);
  const body = parts["word/document.xml"] ?? fail("invalid_file");
  const numbered = numberedLists(parts["word/numbering.xml"]);
  const fromStyle = styleLists(parts["word/styles.xml"]);
  const out: { text: string; list: boolean }[] = [];
  let line = "";
  let heading = 0;
  let list: { id: string; level: number } | null = null;
  let inText = false;
  let skipped = 0;
  let tables = 0;
  let rows: string[][] = [];
  let cell: string[] = [];

  const endParagraph = () => {
    const text = line.trim();
    if (text && tables) cell.push(text);
    else if (text) {
      const marker = list
        ? "   ".repeat(list.level) + (numbered.has(list.id) ? "1. " : "- ")
        : heading
          ? "#".repeat(heading) + " "
          : "";
      out.push({ text: marker + literal(text), list: !!list });
    }
    line = "";
    heading = 0;
    list = null;
  };
  const endTable = () => {
    const width = Math.max(0, ...rows.map((r) => r.length));
    if (!width) return;
    const row = (cells: string[]) =>
      "| " +
      Array.from({ length: width }, (_, i) => literal(cells[i] ?? "").replace(/\|/g, "\\|")).join(
        " | ",
      ) +
      " |";
    const rule = "| " + Array.from({ length: width }, () => "---").join(" | ") + " |";
    out.push({ text: [row(rows[0]!), rule, ...rows.slice(1).map(row)].join("\n"), list: false });
    rows = [];
  };

  walk(
    body,
    ({ name, attrs, close, empty }) => {
      // Text boxes are stored twice; the second copy is the fallback for old programs.
      if (name === "Fallback" && !empty) skipped += close ? -1 : 1;
      if (skipped) return;
      if (name === "t") inText = !close && !empty;
      else if (name === "p" && (close || empty)) endParagraph();
      else if (name === "tbl" && !empty) {
        tables += close ? -1 : 1;
        if (!tables) endTable();
      } else if (name === "tr" && !close && tables === 1) rows.push([]);
      else if (name === "tc" && close && tables === 1) {
        rows[rows.length - 1]?.push(cell.join(" "));
        cell = [];
      } else if (close) return;
      else if (name === "br" || name === "cr") line += tables ? " " : "\n";
      else if (name === "tab" && !attrs["pos"]) line += " ";
      else if (name === "pStyle") {
        const style = /^(?:heading\s*([1-6])|(title))$/i.exec(attrs["val"] ?? "");
        if (style) heading = style[2] ? 1 : Number(style[1]);
        list ??= fromStyle.get(attrs["val"] ?? "") ?? null;
      } else if (name === "ilvl") {
        list = { id: list?.id ?? "", level: Math.min(Number(attrs["val"]) || 0, 8) };
      } else if (name === "numId" && attrs["val"] !== "0") {
        list = { level: list?.level ?? 0, id: attrs["val"] ?? "" };
      }
    },
    (value) => {
      if (inText && !skipped) line += value;
    },
  );
  endParagraph();
  return out
    .map((block, i) => (i && !(block.list && out[i - 1]!.list) ? "\n" : "") + block.text)
    .join("\n");
}

/* Excel */

const BUILT_IN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** Style positions whose number means a date or time. */
function dateStyles(part: Uint8Array | undefined) {
  const custom = new Set<number>();
  const styles: boolean[] = [];
  let inCells = false;
  walk(part, ({ name, attrs, close }) => {
    if (name === "cellXfs") inCells = !close;
    else if (close) return;
    else if (name === "numFmt") {
      const code = (attrs["formatCode"] ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
      if (/[ymdhs]/i.test(code)) custom.add(Number(attrs["numFmtId"]));
    } else if (name === "xf" && inCells) {
      const id = Number(attrs["numFmtId"] ?? 0);
      styles.push(BUILT_IN_DATES.has(id) || custom.has(id));
    }
  });
  return styles;
}

function dateText(serial: number, from1904: boolean) {
  const epoch = from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const at = new Date(epoch + Math.round(serial * 86_400) * 1000);
  if (Number.isNaN(at.getTime())) return String(serial);
  const [day, time] = at.toISOString().slice(0, 19).split("T") as [string, string];
  const clock = time.endsWith(":00") ? time.slice(0, 5) : time;
  if (serial >= 0 && serial < 1) return clock;
  return time === "00:00:00" ? day : `${day} ${clock}`;
}

const columnIndex = (reference: string) =>
  [...(/^[A-Z]+/.exec(reference)?.[0] ?? "")].reduce(
    (n, letter) => n * 26 + letter.charCodeAt(0) - 64,
    0,
  ) - 1;

function sharedStrings(part: Uint8Array | undefined) {
  const list: string[] = [];
  let current = "";
  let inText = false;
  let phonetic = false;
  walk(
    part,
    ({ name, close, empty }) => {
      if (name === "si" && (close || empty)) {
        list.push(current);
        current = "";
      } else if (name === "rPh") phonetic = !close && !empty;
      else if (name === "t") inText = !close && !empty;
    },
    (value) => {
      if (inText && !phonetic) current += value;
    },
  );
  return list;
}

// A leading "=" would run as a formula if the CSV were opened in a spreadsheet program.
const csvCell = (value: string, isText: boolean) => {
  const safe = isText && value.startsWith("=") ? "'" + value : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The first visible sheet as CSV, with the values last calculated for any formulas. */
export function fromXlsx(bytes: Uint8Array): { csv: string; sheet: string; sheets: number } {
  const parts = open(
    bytes,
    /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/,
  );
  const sheets: { name: string; id: string; hidden: boolean }[] = [];
  let from1904 = false;
  walk(parts["xl/workbook.xml"] ?? fail("invalid_file"), ({ name, attrs, close }) => {
    if (close) return;
    if (name === "workbookPr") from1904 = ["1", "true"].includes(attrs["date1904"] ?? "");
    if (name === "sheet")
      sheets.push({
        name: attrs["name"] ?? "",
        id: attrs["r:id"] ?? "",
        hidden: !!attrs["state"] && attrs["state"] !== "visible",
      });
  });
  const chosen = sheets.find((s) => !s.hidden) ?? fail("invalid_file");
  let target = "";
  walk(parts["xl/_rels/workbook.xml.rels"], ({ name, attrs }) => {
    if (name === "Relationship" && attrs["Id"] === chosen.id) target = attrs["Target"] ?? "";
  });
  const sheet =
    parts[target.startsWith("/") ? target.slice(1) : "xl/" + target] ?? fail("invalid_file");

  const shared = sharedStrings(parts["xl/sharedStrings.xml"]);
  const dates = dateStyles(parts["xl/styles.xml"]);
  const rows: string[][] = [];
  let row: string[] = [];
  let at = { column: 0, type: "n", style: 0 };
  let value = "";
  let reading = false;
  let next = 0;
  walk(
    sheet,
    ({ name, attrs, close, empty }) => {
      if (name === "row" && !close) {
        next = Number(attrs["r"] ?? rows.length + 1);
        if (!(next >= 1 && next <= ROW_LIMIT)) fail("too_large");
        row = [];
        if (empty) return;
      } else if (name === "row") {
        while (rows.length < next - 1) rows.push([]);
        rows[next - 1] = row;
      } else if (name === "c" && !close) {
        const column = attrs["r"] ? columnIndex(attrs["r"]) : row.length;
        if (!(column >= 0 && column < COLUMN_LIMIT)) fail("too_large");
        at = { column, type: attrs["t"] ?? "n", style: Number(attrs["s"] ?? 0) };
        value = "";
      } else if (name === "v" || name === "t") reading = !close && !empty;
      else if (name === "c" && value !== "") {
        const isText = ["s", "str", "inlineStr"].includes(at.type);
        const shown =
          at.type === "s"
            ? (shared[Number(value)] ?? "")
            : at.type === "b"
              ? value === "1"
                ? "TRUE"
                : "FALSE"
              : at.type === "n" && dates[at.style]
                ? dateText(Number(value), from1904)
                : value;
        while (row.length < at.column) row.push("");
        row[at.column] = csvCell(shown, isText);
        value = "";
      }
    },
    (text) => {
      if (reading) value += text;
    },
  );
  while (rows.length && !rows[rows.length - 1]!.some(Boolean)) rows.pop();
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const csv = rows
    .map((r) => Array.from({ length: width }, (_, i) => r[i] ?? "").join(","))
    .join("\n");
  return { csv, sheet: chosen.name, sheets: sheets.length };
}
