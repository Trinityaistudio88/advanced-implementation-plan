/** The shape of a customer access key. Shared by the app and the server; grants nothing by itself. */
export const ACCESS_KEY_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BODY_LENGTH = 25;
const BODY = new RegExp("^[" + ACCESS_KEY_ALPHABET + "]{" + BODY_LENGTH + "}$");

export function formatAccessKey(body: string): string {
  return "TRI-" + body.match(/.{5}/g)!.join("-");
}

/** Forgives how people retype a key (case, spaces, dashes, O for 0, I or L for 1). */
export function normalizeAccessKey(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 64) return null;
  const compact = input.toUpperCase().replace(/[\s-]/g, "");
  if (!compact.startsWith("TRI")) return null;
  const body = compact.slice(3).replaceAll("O", "0").replace(/[IL]/g, "1");
  return BODY.test(body) ? formatAccessKey(body) : null;
}
