import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { liftsLimit, parseBudgetInput } from "@/domain/budget-input";
import { callApi } from "./api";

interface Budget {
  limits: {
    daily: number | null;
    monthly: number | null;
    dailyCents?: number | null;
    monthlyCents?: number | null;
  };
  used: { day: number; month: number; dayCents: number; monthCents: number };
  preferences?: { preferred: string | null; blocked: string[]; maxAgents: number | null };
}

const asDollars = (cents: number | null | undefined) => (cents == null ? "" : String(cents / 100));

export function LiveBudget() {
  const { t } = useI18n();
  const [data, setData] = useState<Budget | null>(null);
  const [daily, setDaily] = useState("");
  const [monthly, setMonthly] = useState("");
  const [dailyUsd, setDailyUsd] = useState("");
  const [monthlyUsd, setMonthlyUsd] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [preferred, setPreferred] = useState("");
  const [blocked, setBlocked] = useState("");
  const [agents, setAgents] = useState("");
  const load = useCallback(async (body?: object) => {
    setBusy(true);
    setSaved(false);
    try {
      const next: Budget = await callApi("budget", body);
      setData(next);
      setDaily(String(next.limits.daily ?? ""));
      setMonthly(String(next.limits.monthly ?? ""));
      setDailyUsd(asDollars(next.limits.dailyCents));
      setMonthlyUsd(asDollars(next.limits.monthlyCents));
      setPreferred(next.preferences?.preferred ?? "");
      setBlocked(next.preferences?.blocked.join(", ") ?? "");
      setAgents(String(next.preferences?.maxAgents ?? ""));
      setNotice("");
      if (body) setSaved(true);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "request_failed");
      if (e instanceof Error && e.message === "budget_changed") setData(null);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!data)
    return (
      <div className="grid gap-2">
        <p role="status">{notice ? t("Could not load AI limits") : t("Loading AI limits")}</p>
        {notice ? (
          <Button size="sm" variant="outline" onClick={() => void load()}>
            {t("Try again")}
          </Button>
        ) : null}
      </div>
    );
  const moneySupported =
    data.limits.dailyCents !== undefined && data.limits.monthlyCents !== undefined;
  const save = () => {
    const nextDaily = parseBudgetInput(daily),
      nextMonthly = parseBudgetInput(monthly),
      nextDailyCents = parseBudgetInput(dailyUsd, true),
      nextMonthlyCents = parseBudgetInput(monthlyUsd, true),
      maxAgents = parseBudgetInput(agents);
    if (
      nextDaily === undefined ||
      nextMonthly === undefined ||
      (moneySupported && (nextDailyCents === undefined || nextMonthlyCents === undefined)) ||
      maxAgents === undefined ||
      (maxAgents !== null && (maxAgents < 1 || maxAgents > 20))
    ) {
      setNotice(t("Enter valid nonnegative limits and between 1 and 20 agents."));
      setSaved(false);
      return;
    }
    if (
      liftsLimit(data.limits.daily, nextDaily) ||
      liftsLimit(data.limits.monthly, nextMonthly) ||
      (moneySupported &&
        (liftsLimit(data.limits.dailyCents, nextDailyCents ?? null) ||
          liftsLimit(data.limits.monthlyCents, nextMonthlyCents ?? null)))
    ) {
      if (
        !window.confirm(
          t(
            "This increases or removes an existing AI limit. Confirm you want to raise the permitted usage.",
          ),
        )
      )
        return;
    }
    void load({
      daily: nextDaily,
      monthly: nextMonthly,
      ...(moneySupported
        ? {
            dailyCents: nextDailyCents,
            monthlyCents: nextMonthlyCents,
            expectedLimits: data.limits,
          }
        : {}),
      ...(data.preferences
        ? {
            preferred: preferred.trim() || null,
            blocked: blocked
              .split(",")
              .map((m) => m.trim())
              .filter(Boolean),
            maxAgents,
          }
        : {}),
    });
  };
  return (
    <section className="grid gap-2 rounded-xl border p-4 text-sm">
      <h3 className="font-semibold">{t("AI usage limits")}</h3>
      <p className="text-muted-foreground">
        {t("Leave empty for no limit. New AI calls stop at the limit.")}
      </p>
      <label className="grid gap-1">
        {t("Daily token limit")}
        <Input
          inputMode="numeric"
          value={daily}
          disabled={busy}
          onChange={(e) => setDaily(e.target.value)}
        />
      </label>
      <p>
        {t("Used today")}: {data.used.day}
      </p>
      <label className="grid gap-1">
        {t("Monthly token limit")}
        <Input
          inputMode="numeric"
          value={monthly}
          disabled={busy}
          onChange={(e) => setMonthly(e.target.value)}
        />
      </label>
      <p>
        {t("Used this month")}: {data.used.month}
      </p>
      {moneySupported ? (
        <>
          <label className="grid gap-1">
            {t("Daily spending limit (USD)")}
            <Input
              inputMode="decimal"
              disabled={busy}
              value={dailyUsd}
              onChange={(e) => setDailyUsd(e.target.value)}
            />
          </label>
          <p>
            {t("Used today")}: ${(data.used.dayCents / 100).toFixed(2)}
          </p>
          <label className="grid gap-1">
            {t("Monthly spending limit (USD)")}
            <Input
              inputMode="decimal"
              disabled={busy}
              value={monthlyUsd}
              onChange={(e) => setMonthlyUsd(e.target.value)}
            />
          </label>
          <p>
            {t("Used this month")}: ${(data.used.monthCents / 100).toFixed(2)}
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">
          {t(
            "This server version does not report monetary limits. Existing ceilings will not be changed by this form.",
          )}
        </p>
      )}
      <label className="grid gap-1">
        {t("Preferred model")}
        <Input disabled={busy} value={preferred} onChange={(e) => setPreferred(e.target.value)} />
      </label>
      <label className="grid gap-1">
        {t("Never use these models (comma separated; end with / to block a provider)")}
        <Input disabled={busy} value={blocked} onChange={(e) => setBlocked(e.target.value)} />
      </label>
      <label className="grid gap-1">
        {t("Agents working at once, at most")}
        <Input
          inputMode="numeric"
          disabled={busy}
          value={agents}
          onChange={(e) => setAgents(e.target.value)}
        />
      </label>
      {notice && (
        <p role="status" className="text-destructive">
          {notice}
        </p>
      )}
      {saved ? (
        <p role="status" className="text-sm">
          {t("Limits saved on your server.")}
        </p>
      ) : null}
      <Button size="sm" disabled={busy} onClick={save}>
        {t("Save limits")}
      </Button>
    </section>
  );
}
