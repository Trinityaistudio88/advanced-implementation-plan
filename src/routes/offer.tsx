import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { TIER_ORDER } from "@/domain/entitlements";
import { tierQuote } from "@/domain/pricing";
import { useI18n } from "@/i18n";
import { Input } from "@/components/ui/input";
import { useStore } from "@/licensing/useStore";
import { PlanCard } from "@/licensing/commerce";
import { TIER_NAME } from "@/licensing/Gate";
import { useTryPlan } from "@/personalization/useTryPlan";
import { Wordmark } from "@/shell/AppShell";
import { LanguageToggle } from "@/shell/LanguageToggle";

const TITLE = "TRINITY ONE — Your day, handled from your phone";
const DESCRIPTION =
  "An assistant that plans your day, writes your follow-ups and talks back. One-time price, no app store.";

/** The page to share with buyers. Public, and never behind the welcome screen. */
export const Route = createFileRoute("/offer")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "/demo-poster.jpg" },
    ],
  }),
  component: Offer,
});

/**
 * iPhones only play video from a server that answers byte ranges, and the self-hosted one does
 * not. A copy held by the page always does.
 */
function useWholeFile(url: string) {
  const [local, setLocal] = useState<string>();
  useEffect(() => {
    let made: string | undefined;
    const stop = new AbortController();
    fetch(url, { signal: stop.signal })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((blob) => setLocal((made = URL.createObjectURL(blob))))
      .catch(() => {
        if (!stop.signal.aborted) setLocal(url);
      });
    return () => {
      stop.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);
  return local;
}

function Offer() {
  const video = useWholeFile("/demo.mp4");
  const { t } = useI18n();
  const tryPlan = useTryPlan();
  const store = useStore();
  const steps = [
    t("Get your access key after you pay."),
    t("Open the app on your phone and add it to your home screen."),
    t("Enter your key and say hello."),
  ];
  return (
    <main className="mx-auto max-w-5xl px-5 pt-safe pb-16">
      <header className="flex items-center justify-between pt-5">
        <Wordmark className="text-base" />
        <LanguageToggle />
      </header>

      <section className="mt-10 grid items-center gap-8 md:grid-cols-2">
        <div>
          <h1 className="font-display text-4xl text-balance sm:text-6xl">
            {t("Your day, handled from your phone.")}
          </h1>
          <p className="mt-4 text-lg text-muted-foreground">
            {t("Trinity plans your day, writes your follow-ups and talks back.")}
          </p>
          <div className="mt-6 grid gap-2 sm:flex">
            <Button asChild size="lg" className="rounded-full">
              <a href="#plans">{t("See plans")}</a>
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="rounded-full"
              onClick={() => void tryPlan("omni")}
            >
              {t("Try it free")}
            </Button>
          </div>
        </div>
        <figure className="mx-auto w-full max-w-[17rem]">
          <video
            className="surface w-full overflow-hidden rounded-[2rem]"
            src={video}
            poster="/demo-poster.jpg"
            controls
            muted
            playsInline
            preload="metadata"
            aria-label={t("Demonstration video")}
          />
          <figcaption className="mt-2 text-center text-xs text-muted-foreground">
            {t("Recorded in the demonstration. Answers shown are samples.")}
          </figcaption>
        </figure>
      </section>

      <section className="mt-14">
        <ol className="grid gap-3 sm:grid-cols-3">
          {steps.map((step, i) => (
            <li key={step} className="surface flex items-start gap-3 p-5 text-sm">
              <span className="medallion size-8 shrink-0">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </section>

      <section id="plans" className="mt-14 scroll-mt-4">
        <h2 className="font-display text-3xl">{t("Choose your plan")}</h2>
        {store.paid ? (
          <p role="status" className="surface surface-lit mt-4 p-4 text-sm">
            {t("Payment received. Your access key is on its way to your email.")}
          </p>
        ) : null}
        {store.open ? (
          <div className="mt-4 grid max-w-md gap-2">
            <label htmlFor="buy-email" className="text-sm font-medium">
              {t("Where should we send your key?")}
            </label>
            <Input
              id="buy-email"
              type="email"
              autoComplete="email"
              value={store.email}
              onChange={(e) => store.setEmail(e.target.value)}
              className="h-12"
            />
            {store.problem ? (
              <p role="alert" className="text-sm text-destructive">
                {t(store.problem)}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="mt-5 grid gap-3 lg:grid-cols-3">
          {TIER_ORDER.map((tier) => (
            <PlanCard
              key={tier}
              tier={tier}
              current={false}
              firm={store.open}
              quote={tierQuote(null, tier)}
              action={
                store.open ? (
                  <Button size="lg" disabled={store.busy} onClick={() => void store.buy(tier)}>
                    {t("Buy {tier}", { tier: TIER_NAME[tier] })}
                  </Button>
                ) : (
                  <Button variant="outline" size="lg" onClick={() => void tryPlan(tier)}>
                    {t("Try {tier} free", { tier: TIER_NAME[tier] })}
                  </Button>
                )
              }
            />
          ))}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          {t("AI usage uses your own AI account or a token pack. Plans do not renew.")}
        </p>
      </section>

      <footer className="mt-12 flex flex-wrap gap-4 text-sm">
        <Link to="/get" className="text-primary-text">
          {t("Add to your phone")}
        </Link>
        <Link to="/welcome" className="text-primary-text">
          {t("I have a key")}
        </Link>
      </footer>
    </main>
  );
}
