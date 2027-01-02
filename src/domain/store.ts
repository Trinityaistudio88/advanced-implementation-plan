/**
 * Where each plan is paid for: your own checkout links (for example GoHighLevel payment links).
 * A plan with no https link offers the free demonstration instead of a Buy button.
 */
import type { Tier } from "./types";

export const BUY_LINKS: Partial<Record<Tier, string>> = {};

export function buyLink(tier: Tier, links: Partial<Record<Tier, string>> = BUY_LINKS) {
  const link = links[tier];
  return link?.startsWith("https://") ? link : null;
}
