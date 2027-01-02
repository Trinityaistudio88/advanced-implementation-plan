import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

type Balance = { available: string; renews: boolean };
const tokens = (milliunits: string) => (BigInt(milliunits) / 1000n).toLocaleString();

/** TRINITY AI tokens left, and the seller's page for more tokens or a higher plan. */
export function LiveTokens() {
  const { t } = useI18n();
  const [state, setState] = useState<{ balance: Balance; store: string | null } | null>(null);
  useEffect(() => {
    let on = true;
    callApi("intelligence").then(
      (r) => {
        if (on && r.managedCreditsEnabled && r.credits)
          setState({ balance: r.credits, store: r.storeUrl ?? null });
      },
      () => {},
    );
    return () => {
      on = false;
    };
  }, []);
  if (!state) return null;
  return (
    <section className="mb-6 grid gap-2 rounded-xl border p-4" aria-label={t("TRINITY AI tokens")}>
      <h3 className="font-semibold">{t("TRINITY AI tokens")}</h3>
      <p className="text-2xl font-semibold">{tokens(state.balance.available)}</p>
      <p className="text-xs text-muted-foreground">
        {state.balance.renews
          ? t("Left now. Your plan's tokens refill on the 1st; bought tokens stay until used.")
          : t("Left now. Your own AI connection uses none of these.")}
      </p>
      {state.store && (
        <Button asChild variant="outline">
          <a href={state.store} target="_blank" rel="noreferrer">
            {t("Get more tokens or upgrade")}
          </a>
        </Button>
      )}
    </section>
  );
}
