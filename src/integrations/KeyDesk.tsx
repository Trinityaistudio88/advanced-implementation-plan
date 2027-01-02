import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChoiceChip, PageHeader, Pill } from "@/design-system/ui";
import { TIER_ORDER, tierRank } from "@/domain/entitlements";
import type { Tier } from "@/domain/types";
import { useI18n } from "@/i18n";
import { TIER_NAME } from "@/licensing/Gate";
import { callApi } from "./api";

type Customer = {
  email: string;
  tier: Tier;
  paid: boolean;
  hasKey: boolean;
  lastUsed: string | null;
  devices: number;
};
type Issued = { email: string; key: string; tier: Tier; message: string };

const PROBLEMS: Record<string, string> = {
  not_found: "Sign in with an owner address first. The key desk is closed to everyone else.",
  authentication_required:
    "Sign in with an owner address first. The key desk is closed to everyone else.",
  wrong_passphrase: "Wrong passphrase.",
  too_many_attempts: "Too many attempts. Try again in 15 minutes.",
  keys_not_configured: "Access keys are not set up on your server yet.",
  invalid_email: "Check the email address.",
  already_has_plan: "This customer already has a plan. Find them below.",
  paid_by_processor: "This customer paid online. Refund or change the payment in Stripe.",
  not_higher: "Choose a higher plan.",
  no_active_plan: "This customer has no active plan.",
  no_key: "This customer has no key yet.",
  not_configured: "Email delivery is not set up on your server yet. Copy the message instead.",
  unavailable: "The email could not be sent. Copy the message instead.",
};

/**
 * Create, show, send and withdraw access keys. The server decides who may do it; the passphrase
 * stays in memory only and is gone when the page closes.
 */
export function KeyDesk() {
  const { t } = useI18n();
  const [passphrase, setPassphrase] = useState("");
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [search, setSearch] = useState("");
  const [email, setEmail] = useState("");
  const [tier, setTier] = useState<Tier>("pro");
  const [issued, setIssued] = useState<Issued | null>(null);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [armed, setArmed] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask(action: string, data: object = {}) {
    return callApi("admin", { passphrase, action, ...data });
  }
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    setNote("");
    try {
      await work();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setProblem(PROBLEMS[code] ?? "Your server could not do that. Nothing was changed.");
    } finally {
      setBusy(false);
      setArmed("");
    }
  }
  const load = async () => setCustomers((await ask("list", { search })).customers);
  const act = (action: string, address: string, extra: object = {}) =>
    run(async () => {
      const result = await ask(action, { email: address, ...extra });
      if (result.key) setIssued(result as Issued);
      else {
        setIssued(null);
        setNote(action === "send" ? "Sent." : "Done.");
      }
      await load();
    });
  /** Withdrawing access takes a second tap, so a slip never locks a customer out. */
  const confirmThen = (id: string, go: () => void) => () => (armed === id ? go() : setArmed(id));

  const submit = (work: () => Promise<void>) => (event: FormEvent) => {
    event.preventDefault();
    void run(work);
  };

  return (
    <main className="mx-auto grid max-w-2xl grid-cols-[minmax(0,1fr)] gap-5 px-5 pt-safe pb-16">
      <div className="pt-6">
        <PageHeader
          eyebrow={t("Owner only")}
          title={t("Key desk")}
          description={t("Create access keys, choose the plan and manage your customers.")}
        />
        <Link to="/" className="text-sm text-primary-text">
          {t("Back to the app")}
        </Link>
      </div>
      {problem ? (
        <p role="alert" className="surface p-4 text-sm text-destructive">
          {t(problem)}
        </p>
      ) : null}
      {note ? (
        <p role="status" className="surface p-4 text-sm">
          {t(note)}
        </p>
      ) : null}

      {customers === null ? (
        <form className="surface grid gap-3 p-5" onSubmit={submit(load)}>
          <label htmlFor="desk-pass" className="text-sm font-medium">
            {t("Admin passphrase")}
          </label>
          <Input
            id="desk-pass"
            type="password"
            autoComplete="current-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className="h-12"
          />
          <Button type="submit" size="lg" disabled={busy || !passphrase}>
            {t("Open key desk")}
          </Button>
        </form>
      ) : (
        <>
          <form
            className="surface grid gap-3 p-5"
            onSubmit={submit(async () => {
              const result = (await ask("create", { email, tier })) as Issued;
              setIssued(result);
              setEmail("");
              await load();
            })}
          >
            <h2 className="font-semibold">{t("New key")}</h2>
            <Input
              type="email"
              aria-label={t("Customer email")}
              placeholder={t("Customer email")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-12"
            />
            <div className="flex flex-wrap gap-2" role="group" aria-label={t("Plan")}>
              {TIER_ORDER.map((option) => (
                <ChoiceChip key={option} selected={tier === option} onClick={() => setTier(option)}>
                  {TIER_NAME[option]}
                </ChoiceChip>
              ))}
            </div>
            <Button type="submit" size="lg" disabled={busy || !email}>
              {t("Create {tier} key", { tier: TIER_NAME[tier] })}
            </Button>
          </form>

          {issued ? (
            <section className="surface surface-lit grid gap-3 p-5" aria-label={t("Access key")}>
              <p className="text-sm">
                {issued.email} · {TIER_NAME[issued.tier]}
              </p>
              <p className="break-all font-mono text-lg font-semibold">{issued.key}</p>
              <pre className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                {issued.message}
              </pre>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() =>
                    void run(async () => {
                      await navigator.clipboard.writeText(issued.message);
                      setNote("Copied.");
                    })
                  }
                >
                  {t("Copy message")}
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void act("send", issued.email)}
                >
                  {t("Email it")}
                </Button>
                <Button variant="ghost" onClick={() => setIssued(null)}>
                  {t("Hide")}
                </Button>
              </div>
            </section>
          ) : null}

          <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
            <form className="flex gap-2" role="search" onSubmit={submit(load)}>
              <Input
                type="search"
                aria-label={t("Search by email")}
                placeholder={t("Search by email")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-11 min-w-0 flex-1"
              />
              <Button type="submit" variant="outline" disabled={busy}>
                {t("Search")}
              </Button>
            </form>
            {customers.length === 0 ? (
              <p className="surface p-5 text-sm text-muted-foreground">
                {t("No customers found.")}
              </p>
            ) : null}
            {customers.map((c) => (
              <article key={c.email} className="surface grid gap-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 break-all text-sm font-semibold">{c.email}</p>
                  <Pill>{TIER_NAME[c.tier]}</Pill>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t(c.paid ? "Paid online" : "Added by you")} ·{" "}
                  {t(c.hasKey ? "Key active" : "No key")} · {t("{n} devices", { n: c.devices })}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy} onClick={() => void act("show", c.email)}>
                    {t("Show key")}
                  </Button>
                  {c.paid
                    ? null
                    : TIER_ORDER.filter((up) => tierRank(up) > tierRank(c.tier)).map((up) => (
                        <Button
                          key={up}
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void act("upgrade", c.email, { tier: up })}
                        >
                          {t("Upgrade to {tier}", { tier: TIER_NAME[up] })}
                        </Button>
                      ))}
                  {c.hasKey ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={confirmThen("revoke" + c.email, () => void act("revoke", c.email))}
                    >
                      {t(armed === "revoke" + c.email ? "Tap again to replace" : "Replace key")}
                    </Button>
                  ) : null}
                  {c.paid ? null : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={confirmThen("end" + c.email, () => void act("end", c.email))}
                    >
                      {t(armed === "end" + c.email ? "Tap again to end" : "End access")}
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
