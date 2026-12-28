import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

interface Budget {
  limits: {
    daily: number | null;
    monthly: number | null;
    dailyCents: number | null;
    monthlyCents: number | null;
  };
  used: { day: number; month: number; dayCents: number; monthCents: number };
  preferences?: { preferred: string | null; blocked: string[]; maxAgents: number | null };
}

const asLimit = (text: string) => (text.trim() ? Number(text) : null);

const asDollars = (cents: number | null) => (cents === null ? "" : String(cents / 100));
const asCents = (text: string) => (text.trim() ? Math.round(Number(text) * 100) : null);

export function LiveBudget() {
  const { t } = useI18n();
  const [data, setData] = useState<Budget | null>(null);
  const [daily, setDaily] = useState("");
  const [monthly, setMonthly] = useState("");
  const [dailyUsd, setDailyUsd] = useState("");
  const [monthlyUsd, setMonthlyUsd] = useState("");
  const [notice, setNotice] = useState("");
  const [preferred, setPreferred] = useState("");
  const [blocked, setBlocked] = useState("");
  const [agents, setAgents] = useState("");
  const load = useCallback(async (body?: object) => {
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
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "request_failed");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!data) return notice ? <p role="status">{notice}</p> : null;
  return (
    <section className="grid gap-2 rounded-xl border p-4 text-sm">
      <h3 className="font-semibold">{t("AI usage limits")}</h3>
      <p className="text-muted-foreground">
        {t("Leave empty for no limit. New AI calls stop at the limit.")}
      </p>
      <label className="grid gap-1">
        {t("Daily token limit")}
        <Input type="number" min={0} value={daily} onChange={(e) => setDaily(e.target.value)} />
      </label>
      <p>
        {t("Used today")}: {data.used.day}
      </p>
      <label className="grid gap-1">
        {t("Monthly token limit")}
        <Input type="number" min={0} value={monthly} onChange={(e) => setMonthly(e.target.value)} />
      </label>
      <p>
        {t("Used this month")}: {data.used.month}
      </p>
      <label className="grid gap-1">
        {t("Daily spending limit (USD)")}
        <Input
          type="number"
          min={0}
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
          type="number"
          min={0}
          value={monthlyUsd}
          onChange={(e) => setMonthlyUsd(e.target.value)}
        />
      </label>
      <p>
        {t("Used this month")}: ${(data.used.monthCents / 100).toFixed(2)}
      </p>
      <label className="grid gap-1">
        {t("Preferred model")}
        <Input value={preferred} onChange={(e) => setPreferred(e.target.value)} />
      </label>
      <label className="grid gap-1">
        {t("Never use these models (comma separated; end with / to block a provider)")}
        <Input value={blocked} onChange={(e) => setBlocked(e.target.value)} />
      </label>
      <label className="grid gap-1">
        {t("Agents working at once, at most")}
        <Input
          type="number"
          min={1}
          max={20}
          value={agents}
          onChange={(e) => setAgents(e.target.value)}
        />
      </label>
      {notice && (
        <p role="status" className="text-destructive">
          {notice}
        </p>
      )}
      <Button
        size="sm"
        onClick={() =>
          void load({
            daily: asLimit(daily),
            monthly: asLimit(monthly),
            dailyCents: asCents(dailyUsd),
            monthlyCents: asCents(monthlyUsd),
            preferred: preferred.trim() || null,
            blocked: blocked
              .split(",")
              .map((m) => m.trim())
              .filter(Boolean),
            maxAgents: asLimit(agents),
          })
        }
      >
        {t("Save limits")}
      </Button>
    </section>
  );
}
