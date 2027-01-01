import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DemoTag, PageHeader, Pill, Section, StateView, Surface } from "@/design-system/ui";
import { PACKS } from "@/domain/enhancements";
import { ENTITLEMENTS, NOT_YET_DELIVERED, tierIncludes, type Feature } from "@/domain/entitlements";
import { formatMoney, ORDER_STATUS_LABEL, productBySku, upgradeQuotes } from "@/domain/pricing";
import { formatDate, useI18n } from "@/i18n";
import { TIER_NAME } from "@/licensing/Gate";
import { LiveTokens } from "@/integrations/LiveTokens";
import { Devices } from "@/security/Devices";
import { services } from "@/services";
import { useApp, useLive } from "@/store/store";

export const Route = createFileRoute("/license")({
  head: () => ({
    meta: [
      { title: "License center — TRINITY ONE" },
      {
        name: "description",
        content:
          "Your plan, what it includes, your purchases, add-ons and devices, and how to recover access or reinstall.",
      },
      { property: "og:title", content: "License center — TRINITY ONE" },
      {
        property: "og:description",
        content: "Your plan, purchases, add-ons, devices and account recovery.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LicenseRoute,
});

function LicenseRoute() {
  return useLive() ? <CustomerPlan /> : <LicenseCenter />;
}

/** What a real customer sees: their plan and what it unlocks. Selling happens outside the app. */
function CustomerPlan() {
  const { t, tx } = useI18n();
  const license = useApp((s) => s.license);
  const active = license.status === "active";
  return (
    <>
      <PageHeader
        eyebrow={t("License center")}
        title={active ? `TRINITY ONE ${TIER_NAME[license.tier]}` : t("No active plan")}
        description={
          active
            ? t("Your plan is active. These are the features it includes.")
            : t("This account has no active plan. Contact your seller to restore access.")
        }
      />
      {active ? <LiveTokens /> : null}
      {active ? (
        <Section title={t("Feature entitlements")}>
          <Surface className="p-0">
            <ul>
              {ENTITLEMENTS.filter(
                (e) =>
                  tierIncludes(license.tier, e.minTier) &&
                  !NOT_YET_DELIVERED.has(e.feature as Feature),
              ).map((e) => (
                <li
                  key={e.feature}
                  className="min-h-12 border-b border-hairline px-5 py-3 text-sm last:border-b-0"
                >
                  {tx(e.label)}
                </li>
              ))}
            </ul>
          </Surface>
        </Section>
      ) : null}
    </>
  );
}

const STATUS: Record<string, string> = {
  demo: "Demonstration license",
  pending: "License activation pending",
  active: "License active",
  expired: "License expired",
  refunded: "Refunded",
  under_review: "Access under review",
};

function LicenseCenter() {
  const { t, tx, lang } = useI18n();
  const license = useApp((s) => s.license);
  const purchases = useApp((s) => s.purchases);
  const orders = useApp((s) => s.orders);
  const ownedPacks = useApp((s) => s.ownedPacks);
  const email = useApp((s) => s.customer.email);
  const [key, setKey] = useState("");
  const [keyError, setKeyError] = useState(false);
  const [recoverEmail, setRecoverEmail] = useState(email);
  const [recover, setRecover] = useState<"idle" | "sending" | "sent" | "invalid">("idle");
  const quotes = upgradeQuotes(license.tier);
  const openOrders = orders.filter(
    (o) => o.status !== "license_active" && o.status !== "cancelled",
  );

  const activate = async () => {
    const result = await services.license.activate(key);
    setKeyError(!result.ok);
    if (result.ok) {
      setKey("");
      toast.success(
        t("Demonstration key recognized: {tier}", { tier: TIER_NAME[result.value.tier] }),
      );
    }
  };
  const sendRecovery = async () => {
    setRecover("sending");
    const result = await services.license.recover(recoverEmail);
    setRecover(result.ok ? "sent" : "invalid");
  };

  return (
    <>
      <PageHeader
        eyebrow={t("License center")}
        title={t("Your plan and access")}
        demo
        description={t(
          "In this release the license is a demonstration: it was not bought and no payment was verified. Your account, memory and settings stay the same on every plan.",
        )}
      />

      <div className="grid gap-x-8 lg:grid-cols-2">
        <Section title={t("License")}>
          <Surface>
            <dl className="grid gap-3 text-sm">
              {(
                [
                  [t("Plan"), `TRINITY ONE ${TIER_NAME[license.tier]}`],
                  [t("License ID"), license.id],
                  [t("Status"), t(STATUS[license.status] ?? "Demonstration license")],
                  [t("Activated"), formatDate(license.activatedAt, lang, { dateStyle: "medium" })],
                  [t("License key"), license.key],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="break-all">{value}</dd>
                </div>
              ))}
            </dl>
            <form
              className="mt-5 grid gap-2 border-t border-hairline pt-5 sm:grid-cols-[minmax(0,1fr)_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                void activate();
              }}
            >
              <Input
                aria-label={t("License key")}
                value={key}
                onChange={(e) => {
                  setKey(e.target.value);
                  setKeyError(false);
                }}
                placeholder="TRINITY-DEMO-OMNI"
                className="h-11 font-mono uppercase"
              />
              <Button type="submit" variant="secondary" disabled={!key.trim()}>
                {t("Activate")}
              </Button>
            </form>
            {keyError ? (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {t("This key is not recognized. Demonstration keys look like TRINITY-DEMO-PRO.")}
              </p>
            ) : null}
          </Surface>
        </Section>

        <Section
          title={t("Upgrade options")}
          description={t(
            "You only pay the difference. Credit for your current license is already applied.",
          )}
        >
          {quotes.length === 0 ? (
            <Surface>
              <p className="text-sm font-medium">{t("You have every tier")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("TRINITY ONE OMNI already includes everything in this release.")}
              </p>
            </Surface>
          ) : (
            <ul className="grid gap-2">
              {quotes.map((q) => (
                <li
                  key={q.target}
                  className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">TRINITY ONE {TIER_NAME[q.target]}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("{price} to upgrade, provisional", { price: formatMoney(q.due, lang) })}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="secondary">
                    <Link to="/checkout" search={{ tier: q.target }}>
                      {t("Review upgrade")}
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t("Add-ons you own")}>
          {ownedPacks.length === 0 ? (
            <StateView
              kind="empty"
              title={t("No add-ons yet")}
              description={t("Optional add-ons you choose appear here.")}
              action={
                <Button asChild variant="secondary" size="sm">
                  <Link to="/enhancements/quickstart">{t("See the QuickStart pack")}</Link>
                </Button>
              }
            />
          ) : (
            <ul className="grid gap-2">
              {ownedPacks.map((id) => (
                <li
                  key={id}
                  className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{t(PACKS[id].name)}</p>
                    <p className="text-xs text-muted-foreground">{t(PACKS[id].summary)}</p>
                  </div>
                  <Button asChild size="sm" variant="secondary">
                    <Link to="/enhancements/quickstart">{t("Open")}</Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t("Purchase history")} action={<DemoTag />}>
          {openOrders.length > 0 ? (
            <ul className="mb-4 grid gap-2">
              {openOrders.map((o) => (
                <li
                  key={o.id}
                  className="surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{o.id}</p>
                    <p className="text-xs text-muted-foreground">
                      {t(ORDER_STATUS_LABEL[o.status])}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="secondary">
                    <Link to="/checkout" search={{ order: o.id }}>
                      {t("Continue")}
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          {purchases.length === 0 ? (
            <StateView
              kind="empty"
              title={t("No purchases")}
              description={t(
                "Demonstration tier changes are listed here. No real payment is ever taken.",
              )}
            />
          ) : (
            <ul className="grid">
              {purchases.map((p) => (
                <li
                  key={p.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline py-3 text-sm last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{tx(productBySku(p.sku)?.name) || p.sku}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(p.at, lang, { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                      {t("Demonstration — $0 charged")}
                    </p>
                  </div>
                  <span className="text-muted-foreground line-through">
                    {formatMoney({ amount: p.amount, currency: "USD" }, lang)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title={t("Devices")}
          description={t("Your license follows your account, not a single device.")}
        >
          <Devices />
          <p className="mt-3 text-xs text-muted-foreground">
            {t(
              "Synchronization: not available in this release. Everything is stored in this browser only.",
            )}
          </p>
        </Section>

        <Section
          title={t("Recover access")}
          description={t(
            "Changed phone or lost access? Recovery is by email. Trinity never asks for a license key, password or card number to recover an account.",
          )}
        >
          <form
            className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              void sendRecovery();
            }}
          >
            <Input
              type="email"
              aria-label={t("Email")}
              value={recoverEmail}
              onChange={(e) => {
                setRecoverEmail(e.target.value);
                setRecover("idle");
              }}
              placeholder="name@example.com"
              className="h-11"
            />
            <Button
              type="submit"
              variant="secondary"
              disabled={recover === "sending" || !recoverEmail}
            >
              {recover === "sending" ? t("Sending…") : t("Send recovery link")}
            </Button>
          </form>
          {recover === "sent" ? (
            <p
              role="status"
              className="mt-3 flex items-start gap-2.5 rounded-2xl border border-primary/30 bg-primary/8 p-4 text-sm leading-relaxed"
            >
              <MailCheck className="mt-0.5 size-4 shrink-0 text-primary-text" aria-hidden />
              {t(
                "Demonstration: no purchase lookup was performed and no email was sent. In the real product, your license would be restored to this account.",
              )}
            </p>
          ) : null}
          {recover === "invalid" ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {t("Enter a valid email address.")}
            </p>
          ) : null}
          <h3 className="eyebrow mb-2 mt-6">{t("Reinstalling")}</h3>
          <ol className="grid list-decimal gap-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("Open TRINITY ONE on the new device.")}</li>
            <li>{t("Sign in with the same email.")}</li>
            <li>
              {t("Your plan and add-ons follow your account. Nothing has to be bought again.")}
            </li>
          </ol>
          <Button asChild variant="link" className="mt-2 px-0">
            <Link to="/install">{t("Installation guide")}</Link>
          </Button>
        </Section>
      </div>

      <Section
        title={t("Feature entitlements")}
        description={t("What your current plan includes.")}
      >
        <Surface className="p-0">
          <ul>
            {ENTITLEMENTS.map((e) => {
              const included = tierIncludes(license.tier, e.minTier);
              return (
                <li
                  key={e.feature}
                  className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline px-5 py-2.5 text-sm last:border-b-0"
                >
                  <span className={included ? undefined : "text-muted-foreground"}>
                    {tx(e.label)}
                  </span>
                  {included ? (
                    <Pill tone="success">{t("Included")}</Pill>
                  ) : (
                    <Pill>{TIER_NAME[e.minTier]}</Pill>
                  )}
                </li>
              );
            })}
          </ul>
        </Surface>
      </Section>
    </>
  );
}
