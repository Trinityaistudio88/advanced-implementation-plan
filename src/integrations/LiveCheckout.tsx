import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { formatMoney, tierQuote } from "@/domain/pricing";
import { TIER_ORDER } from "@/domain/entitlements";
import type { Tier } from "@/domain/types";
import { callApi } from "./api";

type CheckoutState = {
  configured: boolean;
  paused: boolean;
  pending: { id: string; createdAt: string } | null;
  tier: Tier | null;
};

export function LiveCheckout() {
  const { t, lang } = useI18n();
  const [state, setState] = useState<CheckoutState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function refresh() {
    setState(await callApi("checkout"));
  }
  useEffect(() => {
    void refresh().catch(() => undefined);
  }, []);
  async function checkout(tier?: Tier) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = tier
        ? await callApi("checkout", { targetTier: tier, packs: [] })
        : await callApi("checkout/resume", {});
      const url = new URL(response.url);
      if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com")
        throw new Error("invalid_checkout_url");
      window.location.assign(url.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : "request_failed");
      await refresh().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }
  if (!state?.configured) return null;
  return (
    <section className="grid gap-3 rounded-xl border p-4" aria-label={t("Sandbox checkout")}>
      <h3 className="font-semibold">{t("Sandbox checkout")}</h3>
      <p className="text-xs text-muted-foreground">
        {t("Test mode only. No real payment or live purchase is enabled.")}
      </p>
      {state.pending ? (
        <div className="grid gap-2">
          <p className="text-sm">{t("An existing test checkout must be resolved first.")}</p>
          <Button
            disabled={busy || state.paused}
            onClick={() => void checkout()}
          >
            {t("Resume test checkout")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {TIER_ORDER.map((tier) => {
            const quote = tierQuote(state.tier, tier);
            if (!quote) return null;
            return (
              <Button
                key={tier}
                size="sm"
                variant="outline"
                disabled={busy || state.paused}
                onClick={() => void checkout(tier)}
              >
                {quote.product.name[lang]} · {formatMoney(quote.due, lang)}
              </Button>
            );
          })}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error === "checkout_review_required"
            ? t("Checkout requires reconciliation. Do not create another payment.")
            : error}
        </p>
      )}
    </section>
  );
}
