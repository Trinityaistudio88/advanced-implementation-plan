/** The seller's page for upgrades and token packs. Selling happens there, never inside the app. */
export function storeUrl(env: Record<string, string | undefined> = Bun.env) {
  try {
    const url = new URL(env["TRINITY_STORE_URL"] ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
