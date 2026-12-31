/** Owner-approved launch contract. Separate SKUs avoid reinterpreting existing one-time receipts. */
export const LAUNCH_VERSION = "2026-12-monthly-v1" as const;
export const MONTHLY_PLANS = Object.freeze({
  "JARVIS-ESSENTIAL-MONTHLY": 1900,
  "JARVIS-PRO-MONTHLY": 4900,
  "JARVIS-OMNI-MONTHLY": 9900,
});
export const CREDITS_SKU = "JARVIS-CREDITS-69" as const;
export const CREDITS_AMOUNT = 6900;
export type MonthlySku = keyof typeof MONTHLY_PLANS;
export type LaunchSku = MonthlySku | typeof CREDITS_SKU;
export interface TestPriceMapping {
  sku: LaunchSku;
  version: typeof LAUNCH_VERSION;
  productId: string;
  priceId: string;
  livemode: false;
  currency: "USD";
  amountMinor: number;
  billing: "monthly" | "one_time";
}
export const LAUNCH_CATALOG = Object.freeze([
  ...Object.entries(MONTHLY_PLANS).map(([sku, amountMinor]) => ({
    sku: sku as MonthlySku,
    amountMinor,
    currency: "USD" as const,
    billing: "monthly" as const,
  })),
  {
    sku: CREDITS_SKU,
    amountMinor: CREDITS_AMOUNT,
    currency: "USD" as const,
    billing: "one_time" as const,
  },
]);
/** Pure metadata validator: never grants access or trusts caller metadata as provider proof. */
export function auditTestMappings(rows: readonly TestPriceMapping[]) {
  const issues: string[] = [];
  const unique = (values: string[]) => new Set(values).size === values.length;
  if (!unique(rows.map((r) => r.sku))) issues.push("duplicate_sku");
  if (!unique(rows.map((r) => r.priceId))) issues.push("duplicate_price");
  if (!unique(rows.map((r) => r.productId))) issues.push("duplicate_product");
  const safeId = (value: string) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
  for (const row of rows) {
    const expected = LAUNCH_CATALOG.find((p) => p.sku === row.sku);
    if (
      !expected ||
      row.version !== LAUNCH_VERSION ||
      row.livemode !== false ||
      !safeId(row.productId) ||
      !safeId(row.priceId) ||
      row.currency !== expected.currency ||
      row.amountMinor !== expected.amountMinor ||
      row.billing !== expected.billing
    ) {
      issues.push("mapping_mismatch:" + row.sku);
    }
  }
  for (const expected of LAUNCH_CATALOG)
    if (!rows.some((row) => row.sku === expected.sku)) {
      issues.push("missing:" + expected.sku);
    }
  return {
    version: LAUNCH_VERSION,
    metadataMatches: issues.length === 0,
    issues,
    mode: "offline_test_review" as const,
    commercialReady: false,
    checkoutEnabled: false,
  };
}
export const LAUNCH_GATES = Object.freeze([
  "verified_test_price_and_subscription_ids",
  "authenticated_provider_event_and_receipt",
  "durable_subscription_invoice_and_credit_ledger",
  "renewals_and_failed_payment",
  "period_end_cancellation_and_proration",
  "refund_and_dispute_reconciliation",
  "workspace_license_activation_and_revocation",
  "independent_release_approval",
] as const);
