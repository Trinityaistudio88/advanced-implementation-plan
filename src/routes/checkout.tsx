import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Circle, CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader, Pill, RovingGroup, Section, StateView, Surface } from "@/design-system/ui";
import { QUICKSTART } from "@/domain/enhancements";
import { hasFeature, TIER_ORDER } from "@/domain/entitlements";
import {
  buildOrder,
  formatMoney,
  ORDER_STATUS_LABEL,
  ownsPack,
  productBySku,
  tierQuote,
  upgradeQuotes,
  type Order,
  type OrderStatus,
  type PackId,
} from "@/domain/pricing";
import type { Tier } from "@/domain/types";
import { useI18n } from "@/i18n";
import { TIER_NAME } from "@/licensing/Gate";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { useApp } from "@/store/store";

interface Search {
  tier?: Tier;
  pack?: PackId;
  order?: string;
}

export const Route = createFileRoute("/checkout")({
  validateSearch: (search: Record<string, unknown>): Search => {
    const tier = search["tier"];
    const order = search["order"];
    return {
      ...(TIER_ORDER.includes(tier as Tier) ? { tier: tier as Tier } : {}),
      ...(search["pack"] === "quickstart" ? { pack: "quickstart" as const } : {}),
      ...(typeof order === "string" && order ? { order: order.slice(0, 40) } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Demonstration checkout — TRINITY ONE" },
      {
        name: "description",
        content:
          "Review a TRINITY ONE upgrade or add-on with a transparent order summary. This checkout is a demonstration: no card is requested and nothing is charged.",
      },
      { property: "og:title", content: "Demonstration checkout — TRINITY ONE" },
      {
        property: "og:description",
        content: "A transparent order summary. No card is requested and nothing is charged.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Checkout,
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FLOW: OrderStatus[] = [
  "payment_pending",
  "verification_unavailable",
  "license_pending",
  "license_active",
];
const EXPLAIN: Record<OrderStatus, string> = {
  payment_pending: "The order exists and is waiting for a payment. Nothing has been charged.",
  verification_unavailable:
    "No payment provider is connected in this release, so no payment can be taken or verified.",
  payment_verified:
    "Set only by the real payment system after it confirms a payment. The demonstration never shows this.",
  license_pending: "The license is being prepared for your account.",
  license_active: "Your plan and add-ons are active on this account.",
  refunded: "A refund was confirmed and the related access was removed.",
  under_review: "Access is paused while a payment question is looked into. Your data is kept.",
  cancelled: "The order was cancelled. Nothing was charged.",
};

function Checkout() {
  const search = Route.useSearch();
  const order = useApp((s) => s.orders.find((o) => o.id === search.order));
  return order ? <OrderStatusView order={order} /> : <OrderForm />;
}

function OrderForm() {
  const { t, tx, lang } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const current = useApp((s) => s.license.tier);
  const customerEmail = useApp((s) => s.customer.email);
  const packOwned = useApp((s) => ownsPack(s.ownedPacks, "quickstart"));
  const ownedPacks = useApp((s) => s.ownedPacks);
  const quotes = upgradeQuotes(current);
  const initialTier =
    search.tier && tierQuote(current, search.tier)
      ? search.tier
      : search.pack
        ? null
        : (quotes[0]?.target ?? null);
  const [tier, setTier] = useState<Tier | null>(initialTier);
  const [withPack, setWithPack] = useState(search.pack === "quickstart");
  const [email, setEmail] = useState(customerEmail);
  const [error, setError] = useState<string | null>(null);

  // The pack needs a plan that can save routines; it is not offered where it could not be used.
  const packUsable = hasFeature(tier ?? current, QUICKSTART.requires);
  const packOffered = !packOwned && packUsable;
  const packs: PackId[] = withPack && packOffered ? ["quickstart"] : [];
  const draft = buildOrder({ currentTier: current, targetTier: tier, packs, ownedPacks });
  const pack = productBySku("TRI-PACK-QUICKSTART");

  const place = () => {
    if (!EMAIL.test(email)) {
      setError(t("Enter a valid email address."));
      return;
    }
    const result = services.checkout.place({ targetTier: tier, packs, email });
    if (!result.ok) {
      setError(t("There is nothing to order. You already own everything selected."));
      return;
    }
    void navigate({ to: ".", search: { order: result.value.id } });
  };

  if (quotes.length === 0 && !packOffered) {
    return (
      <>
        <PageHeader eyebrow={t("Demonstration checkout")} title={t("Nothing to buy")} demo />
        <StateView
          kind="empty"
          title={t("You already have everything")}
          description={t("Your plan includes every level, and you own the available add-on.")}
          action={
            <Button asChild variant="secondary">
              <Link to="/license">{t("Open license center")}</Link>
            </Button>
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={t("Demonstration checkout")}
        title={t("Review your order")}
        demo
        description={t(
          "This checkout shows how buying will work. No card is requested, nothing is charged, and no payment is ever marked as verified.",
        )}
      />
      <div className="grid gap-x-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <Section
            title={t("1. Plan")}
            description={t(
              "You pay the difference. Credit for your current plan is already applied.",
            )}
          >
            <RovingGroup role="radiogroup" label={t("Choose a tier")} className="grid gap-2">
              {quotes.map((q) => (
                <button
                  key={q.target}
                  type="button"
                  role="radio"
                  aria-checked={tier === q.target}
                  onClick={() => setTier(q.target)}
                  className={cn(
                    "grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-4 text-left transition-colors",
                    tier === q.target
                      ? "border-primary bg-primary/8"
                      : "border-border hover:border-input",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">
                      TRINITY ONE {TIER_NAME[q.target]}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {q.credit.amount > 0
                        ? t("{list} minus {credit} credit for {tier}", {
                            list: formatMoney(q.list, lang),
                            credit: formatMoney(q.credit, lang),
                            tier: TIER_NAME[current],
                          })
                        : t("one-time, provisional")}
                    </span>
                  </span>
                  <span className="font-display text-xl">{formatMoney(q.due, lang)}</span>
                </button>
              ))}
              <button
                type="button"
                role="radio"
                aria-checked={tier === null}
                onClick={() => setTier(null)}
                className={cn(
                  "cursor-pointer rounded-2xl border p-4 text-left text-sm transition-colors",
                  tier === null
                    ? "border-primary bg-primary/8"
                    : "border-border text-muted-foreground hover:border-input",
                )}
              >
                {t("Keep {tier}", { tier: TIER_NAME[current] })}
              </button>
            </RovingGroup>
          </Section>

          <Section
            title={t("2. Optional add-on")}
            description={t("Leave it unticked to skip it. You can add it later at the same price.")}
          >
            {packOwned ? (
              <Surface className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm">{t("QuickStart Automation Pack")}</p>
                <Pill tone="success">{t("You own this")}</Pill>
              </Surface>
            ) : !packUsable ? (
              <Surface>
                <p className="text-sm font-medium">{t("QuickStart Automation Pack")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("Not offered with ESSENTIAL: installing its routines needs PRO or OMNI.")}
                </p>
              </Surface>
            ) : (
              <label
                htmlFor="co-pack"
                className="surface grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 p-4"
              >
                <Checkbox
                  id="co-pack"
                  className="mt-0.5"
                  checked={withPack}
                  onCheckedChange={(v) => {
                    setWithPack(v === true);
                    if (v === true)
                      services.analytics.track("enhancement_selected", { pack: "quickstart" });
                  }}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">
                    {t("QuickStart Automation Pack")}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">
                    {t("Twelve ready-to-customize routines with setup guidance.")}
                  </span>
                  <Link
                    to="/enhancements/quickstart"
                    className="mt-1 inline-flex min-h-6 items-center text-sm text-primary-text"
                  >
                    {t("See what is inside")}
                  </Link>
                </span>
                <span className="text-sm">{pack ? formatMoney(pack.price, lang) : null}</span>
              </label>
            )}
          </Section>

          <Section
            title={t("3. Your account")}
            description={t("The license is attached to this email.")}
          >
            <div className="grid max-w-md gap-2">
              <Label htmlFor="co-email">{t("Email")}</Label>
              <Input
                id="co-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError(null);
                }}
                className="h-11"
              />
            </div>
          </Section>

          <Section title={t("4. Payment")}>
            <div className="flex items-start gap-3 rounded-2xl border border-dashed border-border p-5">
              <CreditCard className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0">
                <p className="text-sm font-medium">{t("The secure payment form appears here")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(
                    "It will be provided by the payment service once it is connected. This demonstration never asks for card details.",
                  )}
                </p>
              </div>
            </div>
          </Section>
        </div>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <Surface>
            <h2 className="text-base font-semibold">{t("Order summary")}</h2>
            {draft.ok ? (
              <>
                <ul className="mt-4 grid gap-3 text-sm">
                  {draft.value.items.map((item) => (
                    <li key={item.sku} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                      <span className="min-w-0">
                        <span className="block">{tx(item.name)}</span>
                        <span className="block text-xs text-muted-foreground">{item.sku}</span>
                      </span>
                      <span>{formatMoney(item.price, lang)}</span>
                    </li>
                  ))}
                </ul>
                {draft.value.credit.amount > 0 ? (
                  <p className="mt-3 text-xs text-muted-foreground">
                    {t("Includes {credit} credit for your current license.", {
                      credit: formatMoney(draft.value.credit, lang),
                    })}
                  </p>
                ) : null}
                <p className="mt-4 flex items-baseline justify-between gap-3 border-t border-hairline pt-4 font-semibold">
                  <span>{t("Total")}</span>
                  <span className="font-display text-2xl">
                    {formatMoney(draft.value.total, lang)}
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t(
                    "Provisional. Taxes and currency are calculated by the payment service in the real product.",
                  )}
                </p>
              </>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                {t("Choose a plan or the add-on to see a total.")}
              </p>
            )}
            {error ? (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <Button className="mt-5 w-full" disabled={!draft.ok} onClick={place}>
              {t("Place demonstration order")}
            </Button>
            <p className="mt-2 text-center text-xs text-muted-foreground">
              {t("Nothing is charged.")}
            </p>
          </Surface>
        </aside>
      </div>
    </>
  );
}

function OrderStatusView({ order }: { order: Order }) {
  const { t, tx, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const index = FLOW.indexOf(order.status);
  const cancelled = order.status === "cancelled";

  // A new order asks for verification once, the way a real checkout would after payment.
  useEffect(() => {
    if (order.status !== "payment_pending") return;
    setBusy(true);
    void services.checkout.checkPayment(order.id).finally(() => setBusy(false));
  }, [order.id, order.status]);

  const activate = async () => {
    setBusy(true);
    await services.checkout.activateDemo(order.id);
    setBusy(false);
  };

  return (
    <>
      <PageHeader
        eyebrow={t("Demonstration checkout")}
        title={order.status === "license_active" ? t("Your license is active") : t("Order status")}
        demo
        description={`${order.id} · ${order.email}`}
      />
      <div className="grid gap-x-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <Section>
            <ol aria-label={t("Order status")} className="grid gap-2">
              {(cancelled ? (["payment_pending", "cancelled"] as OrderStatus[]) : FLOW).map(
                (step, i) => {
                  const current = order.status === step;
                  const done = !cancelled && i < index;
                  const working = current && busy;
                  return (
                    <li
                      key={step}
                      aria-current={current ? "step" : undefined}
                      className={cn(
                        "surface grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 p-4",
                        current && "border-primary",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex size-5 items-center justify-center rounded-full",
                          done || (current && step === "license_active")
                            ? "bg-success/15 text-success"
                            : current
                              ? "bg-primary/15 text-primary-text"
                              : "text-muted-foreground/50",
                        )}
                      >
                        {working ? (
                          <Loader2 className="size-3 animate-spin" aria-hidden />
                        ) : done || (current && step === "license_active") ? (
                          <Check className="size-3" aria-hidden />
                        ) : (
                          <Circle className="size-3" aria-hidden />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span
                          className={cn(
                            "block text-sm",
                            current ? "font-semibold" : done ? undefined : "text-muted-foreground",
                          )}
                        >
                          {t(ORDER_STATUS_LABEL[step])}
                        </span>
                        {current ? (
                          <span className="mt-1 block text-sm text-muted-foreground">
                            {t(EXPLAIN[step])}
                          </span>
                        ) : null}
                      </span>
                    </li>
                  );
                },
              )}
            </ol>
            <p role="status" aria-live="polite" className="sr-only">
              {t(ORDER_STATUS_LABEL[order.status])}
            </p>

            {order.status === "verification_unavailable" ? (
              <div className="mt-5 rounded-2xl border border-primary/30 bg-primary/8 p-5">
                <p className="text-sm font-medium">{t("Continue as a demonstration")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(
                    "This applies the order to your demonstration license so you can explore it. It is not a purchase: no payment was taken or verified.",
                  )}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button onClick={() => void activate()} disabled={busy}>
                    {t("Activate demonstration license")}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => services.checkout.cancel(order.id)}
                    disabled={busy}
                  >
                    {t("Cancel order")}
                  </Button>
                </div>
              </div>
            ) : null}

            {order.status === "license_active" ? (
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                <Button asChild>
                  <Link to="/journey">{t("Continue setting up")}</Link>
                </Button>
                <Button asChild variant="secondary">
                  <Link to="/install">{t("Installation guide")}</Link>
                </Button>
                {order.items.some((i) => i.sku === "TRI-PACK-QUICKSTART") ? (
                  <Button asChild variant="secondary" className="sm:col-span-2">
                    <Link to="/enhancements/quickstart">{t("Open the QuickStart pack")}</Link>
                  </Button>
                ) : null}
              </div>
            ) : null}

            {cancelled ? (
              <Button asChild variant="secondary" className="mt-5">
                <Link to="/plans">{t("Back to plans")}</Link>
              </Button>
            ) : null}
          </Section>

          <Section
            title={t("Other states the real product will show")}
            description={t(
              "They need the payment and license systems, which are not connected yet.",
            )}
          >
            <ul className="grid">
              {(["payment_verified", "refunded", "under_review"] as const).map((x) => (
                <li
                  key={x}
                  className="grid gap-1 border-b border-hairline py-3 last:border-b-0 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4"
                >
                  <span className="text-sm font-medium">{t(ORDER_STATUS_LABEL[x])}</span>
                  <span className="text-sm text-muted-foreground">{t(EXPLAIN[x])}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <Surface>
            <h2 className="text-base font-semibold">{t("Order summary")}</h2>
            <ul className="mt-4 grid gap-3 text-sm">
              {order.items.map((item) => (
                <li key={item.sku} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                  <span className="min-w-0">{tx(item.name)}</span>
                  <span>{formatMoney(item.price, lang)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 flex items-baseline justify-between gap-3 border-t border-hairline pt-4 font-semibold">
              <span>{t("Total")}</span>
              <span>{formatMoney(order.total, lang)}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{t("Demonstration — $0 charged")}</p>
          </Surface>
        </aside>
      </div>
    </>
  );
}
