import {
  TIER_ORDER,
  TIER_PRICE,
  requiredTier,
  tierIncludes,
  tierRank,
  type Feature,
} from "./entitlements";
import type { L, Lang, Tier } from "./types";
import { TOKEN_PACKS, type TokenPackSku } from "./ai-tokens";

/**
 * The single place where products, prices and offers are calculated.
 * Every amount is provisional. In production the backend recalculates each
 * quote from verified purchase history; the interface is never the authority.
 */
export type Currency = "USD";
export interface Price {
  /** Minor units (cents), so sums never drift. */
  amount: number;
  currency: Currency;
}

export type PackId = "quickstart";
export type Sku =
  | "TRI-ESSENTIAL"
  | "TRI-PRO"
  | "TRI-OMNI"
  | "TRI-UP-ESS-PRO"
  | "TRI-UP-ESS-OMNI"
  | "TRI-UP-PRO-OMNI"
  | "TRI-PACK-QUICKSTART"
  | TokenPackSku;

export interface Product {
  sku: Sku;
  kind: "tier" | "upgrade" | "enhancement" | "credit";
  name: L;
  price: Price;
  /** The tier this product grants (tier and upgrade products). */
  tier?: Tier;
  /** The tier a customer must already own (upgrade products). */
  from?: Tier;
  pack?: PackId;
}

const usd = (dollars: number): Price => ({ amount: Math.round(dollars * 100), currency: "USD" });
const TIER_LABEL: Record<Tier, string> = { essential: "Essential", pro: "Pro", omni: "Omni" };
const TIER_SKU: Record<Tier, Sku> = {
  essential: "TRI-ESSENTIAL",
  pro: "TRI-PRO",
  omni: "TRI-OMNI",
};
const UPGRADE_SKU: Record<string, Sku> = {
  "essential>pro": "TRI-UP-ESS-PRO",
  "essential>omni": "TRI-UP-ESS-OMNI",
  "pro>omni": "TRI-UP-PRO-OMNI",
};

export const QUICKSTART_PRICE = 9;

/** Upgrade prices are always the difference between two tier prices, never typed in twice. */
export const CATALOG: readonly Product[] = [
  ...TIER_ORDER.map((tier): Product => ({
    sku: TIER_SKU[tier],
    kind: "tier",
    tier,
    price: usd(TIER_PRICE[tier]),
    name: { en: `Trinity One ${TIER_LABEL[tier]}`, es: `Trinity One ${TIER_LABEL[tier]}` },
  })),
  ...TIER_ORDER.flatMap((from) =>
    TIER_ORDER.filter((to) => tierRank(to) > tierRank(from)).map((to): Product => {
      const sku = UPGRADE_SKU[`${from}>${to}`] ?? "TRI-OMNI";
      return {
        sku,
        kind: "upgrade",
        tier: to,
        from,
        price: usd(TIER_PRICE[to] - TIER_PRICE[from]),
        name: {
          en: `${TIER_LABEL[from]} to ${TIER_LABEL[to]} upgrade`,
          es: `Mejora de ${TIER_LABEL[from]} a ${TIER_LABEL[to]}`,
        },
      };
    }),
  ),
  {
    sku: "TRI-PACK-QUICKSTART",
    kind: "enhancement",
    pack: "quickstart",
    price: usd(QUICKSTART_PRICE),
    name: { en: "QuickStart Automation Pack", es: "Pack de automatización QuickStart" },
  },
  ...TOKEN_PACKS.map((pack): Product => ({
    sku: pack.sku,
    kind: "credit",
    price: { amount: pack.priceMinor, currency: "USD" },
    name: {
      en: `${pack.tokens / 1_000_000}M AI tokens`,
      es: `${pack.tokens / 1_000_000}M de tokens de IA`,
    },
  })),
];

export function productBySku(sku: string): Product | undefined {
  return CATALOG.find((p) => p.sku === sku);
}

export function formatMoney(price: Price, lang: Lang): string {
  const whole = price.amount % 100 === 0;
  return new Intl.NumberFormat(lang === "es" ? "es" : "en-US", {
    style: "currency",
    currency: price.currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(price.amount / 100);
}

export interface TierQuote {
  product: Product;
  target: Tier;
  /** Full price of the target tier. */
  list: Price;
  /** Credit for the license value already paid. */
  credit: Price;
  /** What the customer would pay now. */
  due: Price;
}

/**
 * What moving to `target` costs a customer who owns `current` (or nothing).
 * Returns null when the customer already has that tier or a higher one:
 * a tier is never offered twice and there are no paid downgrades.
 */
export function tierQuote(current: Tier | null, target: Tier): TierQuote | null {
  if (current && tierIncludes(current, target)) return null;
  const product = CATALOG.find((p) =>
    current
      ? p.kind === "upgrade" && p.from === current && p.tier === target
      : p.kind === "tier" && p.tier === target,
  );
  if (!product) return null;
  const list = usd(TIER_PRICE[target]);
  return {
    product,
    target,
    list,
    credit: { amount: list.amount - product.price.amount, currency: "USD" },
    due: product.price,
  };
}

/** Every tier above the current one, cheapest first. Empty for Omni. */
export function upgradeQuotes(current: Tier | null): TierQuote[] {
  return TIER_ORDER.map((t) => tierQuote(current, t)).filter((q): q is TierQuote => q !== null);
}

/** The offer that would unlock a feature, or null when the customer already has it. */
export function offerForFeature(current: Tier, feature: Feature): TierQuote | null {
  return tierQuote(current, requiredTier(feature));
}

export function ownsPack(owned: readonly PackId[], pack: PackId): boolean {
  return owned.includes(pack);
}

export interface OrderItem {
  sku: Sku;
  name: L;
  price: Price;
}

export type OrderStatus =
  | "payment_pending"
  | "verification_unavailable"
  | "payment_verified"
  | "license_pending"
  | "license_active"
  | "refunded"
  | "under_review"
  | "cancelled";

export interface Order {
  id: string;
  items: OrderItem[];
  total: Price;
  email: string;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  /** Every order in this release is a demonstration: no payment provider is connected. */
  demo: true;
}

export type OrderError = "nothing_to_buy" | "tier_owned" | "pack_owned";

export interface OrderDraft {
  items: OrderItem[];
  credit: Price;
  total: Price;
}

/** Builds the order summary. Refuses anything the customer already owns. */
export function buildOrder(input: {
  currentTier: Tier | null;
  targetTier: Tier | null;
  packs: readonly PackId[];
  ownedPacks: readonly PackId[];
  creditPack?: boolean;
}): { ok: true; value: OrderDraft } | { ok: false; error: OrderError } {
  const items: OrderItem[] = [];
  let credit = 0;
  if (input.targetTier) {
    const quote = tierQuote(input.currentTier, input.targetTier);
    if (!quote) return { ok: false, error: "tier_owned" };
    items.push({ sku: quote.product.sku, name: quote.product.name, price: quote.due });
    credit = quote.credit.amount;
  }
  for (const pack of new Set(input.packs)) {
    if (ownsPack(input.ownedPacks, pack)) return { ok: false, error: "pack_owned" };
    const product = CATALOG.find((p) => p.pack === pack);
    if (product) items.push({ sku: product.sku, name: product.name, price: product.price });
  }
  if (input.creditPack && (input.currentTier || input.targetTier)) {
    const product = productBySku("TRI-CREDIT-69")!;
    items.push({ sku: product.sku, name: product.name, price: product.price });
  }
  if (items.length === 0) return { ok: false, error: "nothing_to_buy" };
  return {
    ok: true,
    value: {
      items,
      credit: { amount: credit, currency: "USD" },
      total: { amount: items.reduce((sum, i) => sum + i.price.amount, 0), currency: "USD" },
    },
  };
}

/**
 * Order states the demonstration may move through. "payment_verified" is absent on
 * purpose: only a real backend, after a verified provider event, may set it.
 */
const DEMO_NEXT: Partial<Record<OrderStatus, OrderStatus[]>> = {
  payment_pending: ["verification_unavailable", "cancelled"],
  verification_unavailable: ["license_pending", "cancelled"],
  license_pending: ["license_active"],
};

export function canDemoAdvance(from: OrderStatus, to: OrderStatus): boolean {
  return DEMO_NEXT[from]?.includes(to) ?? false;
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  payment_pending: "Payment pending",
  verification_unavailable: "Payment verification unavailable",
  payment_verified: "Payment verified",
  license_pending: "License activation pending",
  license_active: "License active",
  refunded: "Refunded",
  under_review: "Access under review",
  cancelled: "Cancelled",
};
