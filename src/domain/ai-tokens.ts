/** What each plan gets of the TRINITY model, and the packs that add more. A customer who connects
 * their own AI provider pays that provider and uses none of these. */
import type { Tier } from "./types";

/** Tokens in and out. Monthly plans get this every calendar month; a one-time license once. */
export const INCLUDED_TOKENS: Record<Tier, number> = {
  essential: 500_000,
  pro: 2_000_000,
  omni: 5_000_000,
};

/** Model requests a workspace may make per day, whichever model answers them. */
export const DAILY_REQUESTS: Record<Tier, number> = { essential: 50, pro: 200, omni: 600 };

export const TOKEN_PACKS = [
  { sku: "TRI-TOKENS-S", tokens: 1_000_000, priceMinor: 900 },
  { sku: "TRI-TOKENS-M", tokens: 4_000_000, priceMinor: 2900 },
  { sku: "TRI-CREDIT-69", tokens: 12_000_000, priceMinor: 6900 },
] as const;
export type TokenPackSku = (typeof TOKEN_PACKS)[number]["sku"];

export const packTokens = (sku: string) => TOKEN_PACKS.find((p) => p.sku === sku)?.tokens ?? 0;

/** Room for one answer. Higher plans get longer, fuller work. */
export const ANSWER_TOKENS: Record<Tier, number> = { essential: 1000, pro: 2000, omni: 3000 };
