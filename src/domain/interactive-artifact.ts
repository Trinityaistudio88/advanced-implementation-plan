/** Declarative interactive content: no markup, scripts, URLs, expressions or capability grants. */
export const INTERACTIVE_FORMAT = "trinity.artifact/1";
type Base = { format: typeof INTERACTIVE_FORMAT; title: string };
type Cell = string | number | boolean | null;
export type InteractiveArtifact = Base &
  (
    | { kind: "table"; columns: string[]; rows: Cell[][] }
    | { kind: "checklist"; items: { label: string; checked: boolean }[] }
    | {
        kind: "calculator";
        operation: "sum" | "product" | "difference" | "ratio";
        inputs: { label: string; value: number }[];
      }
  );

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (r: Record<string, unknown>, keys: string[]) =>
  Object.keys(r).length === keys.length && keys.every((k) => Object.hasOwn(r, k));
const label = (v: unknown, limit = 120): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= limit;
const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e9;
const cell = (v: unknown): v is Cell =>
  v === null || typeof v === "boolean" || finite(v) || (typeof v === "string" && v.length <= 500);
const base = ["format", "title", "kind"];

export function inspectInteractiveArtifact(
  content: string,
):
  | { status: "not_interactive" }
  | { status: "invalid" }
  | { status: "valid"; artifact: InteractiveArtifact } {
  if (content.length > 100_000) return { status: "invalid" };
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return { status: "not_interactive" };
  }
  if (!record(raw) || raw["format"] !== INTERACTIVE_FORMAT) return { status: "not_interactive" };
  const invalid = { status: "invalid" as const };
  if (!label(raw["title"])) return invalid;
  switch (raw["kind"]) {
    case "table": {
      const { columns, rows } = raw;
      if (
        !exact(raw, [...base, "columns", "rows"]) ||
        !Array.isArray(columns) ||
        columns.length < 1 ||
        columns.length > 12 ||
        !columns.every((c) => label(c, 80)) ||
        new Set(columns.map((c) => String(c).trim().toLowerCase())).size !== columns.length ||
        !Array.isArray(rows) ||
        rows.length > 200 ||
        !rows.every((r) => Array.isArray(r) && r.length === columns.length && r.every(cell))
      )
        return invalid;
      break;
    }
    case "checklist": {
      const { items } = raw;
      if (
        !exact(raw, [...base, "items"]) ||
        !Array.isArray(items) ||
        items.length < 1 ||
        items.length > 100 ||
        !items.every(
          (i) =>
            record(i) &&
            exact(i, ["label", "checked"]) &&
            label(i["label"], 300) &&
            typeof i["checked"] === "boolean",
        )
      )
        return invalid;
      break;
    }
    case "calculator": {
      const { inputs, operation } = raw;
      if (
        !exact(raw, [...base, "operation", "inputs"]) ||
        !["sum", "product", "difference", "ratio"].includes(String(operation)) ||
        !Array.isArray(inputs) ||
        inputs.length < 2 ||
        inputs.length > 8 ||
        ((operation === "difference" || operation === "ratio") && inputs.length !== 2) ||
        !inputs.every(
          (i) =>
            record(i) &&
            exact(i, ["label", "value"]) &&
            label(i["label"], 80) &&
            finite(i["value"]),
        )
      )
        return invalid;
      break;
    }
    default:
      return invalid;
  }
  return { status: "valid", artifact: raw as InteractiveArtifact };
}

export function calculate(
  operation: Extract<InteractiveArtifact, { kind: "calculator" }>["operation"],
  values: number[],
): number | null {
  if (values.length < 2 || values.length > 8 || !values.every(finite)) return null;
  if ((operation === "difference" || operation === "ratio") && values.length !== 2) return null;
  let result: number;
  switch (operation) {
    case "sum":
      result = values.reduce((a, b) => a + b, 0);
      break;
    case "product":
      result = values.reduce((a, b) => a * b, 1);
      break;
    case "difference":
      result = values[0]! - values[1]!;
      break;
    case "ratio":
      if (values[1] === 0) return null;
      result = values[0]! / values[1]!;
      break;
    default:
      return null;
  }
  return Number.isFinite(result) && Math.abs(result) <= Number.MAX_SAFE_INTEGER ? result : null;
}

export function tableRows(
  a: Extract<InteractiveArtifact, { kind: "table" }>,
  query: string,
  sort: number | null,
  descending: boolean,
) {
  const needle = query.trim().toLocaleLowerCase();
  const rows = a.rows.filter(
    (r) =>
      !needle ||
      r.some((c) =>
        String(c ?? "")
          .toLocaleLowerCase()
          .includes(needle),
      ),
  );
  if (sort === null || sort < 0 || sort >= a.columns.length) return rows;
  return rows.sort((a, b) => {
    const x = a[sort],
      y = b[sort];
    const cmp =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x ?? "").localeCompare(String(y ?? ""));
    return descending ? -cmp : cmp;
  });
}

/** A preview edit produces a new ordinary document draft, never a persisted change or a tool call.
 * The schema and calculation bounds are checked again before returning text. */
export function previewDraft(
  artifact: InteractiveArtifact,
  checks: boolean[],
  values: string[],
): string | null {
  let updated: InteractiveArtifact;
  if (artifact.kind === "checklist") {
    if (
      checks.length !== artifact.items.length ||
      !checks.every((v) => typeof v === "boolean") ||
      checks.every((v, i) => v === artifact.items[i]?.checked)
    )
      return null;
    updated = {
      ...artifact,
      items: artifact.items.map((item, i) => ({ ...item, checked: checks[i]! })),
    };
  } else if (artifact.kind === "calculator") {
    const numbers = values.map((v) => (v.trim() ? Number(v) : NaN));
    if (
      numbers.length !== artifact.inputs.length ||
      calculate(artifact.operation, numbers) === null ||
      numbers.every((v, i) => v === artifact.inputs[i]?.value)
    )
      return null;
    updated = {
      ...artifact,
      inputs: artifact.inputs.map((input, i) => ({ ...input, value: numbers[i]! })),
    };
  } else return null;
  const content = JSON.stringify(updated, null, 2);
  return inspectInteractiveArtifact(content).status === "valid" ? content : null;
}
