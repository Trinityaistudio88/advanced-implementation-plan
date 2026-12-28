/** Values an automation needs before it may start. Every declared value is required. */
export const INPUT_TYPES = ["text", "number", "boolean"] as const;
export interface InputField {
  name: string;
  type: (typeof INPUT_TYPES)[number];
}

const NAME = /^[a-z][a-z0-9_]{0,39}$/i;

export function validInputs(raw: unknown): raw is InputField[] {
  if (!Array.isArray(raw) || raw.length > 12) return false;
  const seen = new Set<string>();
  return raw.every((f: InputField) => {
    if (!f || typeof f.name !== "string" || !NAME.test(f.name) || seen.has(f.name)) return false;
    seen.add(f.name);
    return INPUT_TYPES.includes(f.type);
  });
}

/** "email, amount:number" as typed in the editor. Null when it cannot be read. */
export function parseInputs(text: string): InputField[] | null {
  const fields = text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [name = "", type = "text"] = part.split(":").map((s) => s.trim());
      return { name, type: type as InputField["type"] };
    });
  return validInputs(fields) ? fields : null;
}

export const formatInputs = (fields: InputField[] = []) =>
  fields.map((f) => (f.type === "text" ? f.name : `${f.name}:${f.type}`)).join(", ");

/** Names of the declared values that are absent or of the wrong type. */
export function inputProblems(fields: InputField[] | undefined, input: unknown): string[] {
  const values = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return (fields ?? [])
    .filter(({ name, type }) => {
      const v = Object.hasOwn(values, name) ? values[name] : undefined;
      if (type === "text") return typeof v !== "string" || !v.trim();
      return type === "number" ? !Number.isFinite(v) : typeof v !== "boolean";
    })
    .map((f) => f.name);
}
