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

/** What a seller pastes to a buyer after a hand sale. */
export function welcomeMessage(plan: string, key: string, appUrl: string) {
  const link = new URL("/get", appUrl).href;
  const name = plan.toUpperCase();
  return [
    `Welcome to TRINITY ONE ${name}!`,
    `1. Open this on your phone in Safari or Chrome: ${link}`,
    "2. Add it to your home screen, then open it.",
    `3. Enter your access key: ${key}`,
    "Keep the key private. It works on up to 3 devices.",
    "",
    `Bienvenido a TRINITY ONE ${name}.`,
    `1. Abre este enlace en tu teléfono con Safari o Chrome: ${link}`,
    "2. Añádela a tu pantalla de inicio y ábrela.",
    `3. Escribe tu clave de acceso: ${key}`,
    "Guarda la clave en privado. Funciona en hasta 3 dispositivos.",
  ].join("\n");
}
