/** One switch decides test or live. Keys of the other kind are ignored, never mixed. */
export function stripeSettings(env: Record<string, string | undefined>) {
  const live = env["TRINITY_LIVE_SALES"] === "true";
  const prefix = live ? "STRIPE_LIVE_" : "STRIPE_TEST_";
  const key = env[prefix + "SECRET"] ?? "";
  const webhookSecret = env[prefix + "WEBHOOK_SECRET"] ?? "";
  const priceIds: Record<string, string> = JSON.parse(env[prefix + "PRICE_IDS_JSON"] || "{}");
  const enabled =
    (live ? /^(rk|sk)_live_/ : /^(rk|sk)_test_/).test(key) &&
    !!webhookSecret &&
    (env["PUBLIC_APP_URL"] ?? "").startsWith("https://");
  return { live, key, webhookSecret, priceIds, enabled };
}
