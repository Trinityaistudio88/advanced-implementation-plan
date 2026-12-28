import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

interface Budget {
  limits: { daily: number | null; monthly: number | null };
  used: { day: number; month: number };
}

const asLimit = (text: string) => (text.trim() ? Number(text) : null);

export function LiveBudget() {
  const { t } = useI18n();
  const [data, setData] = useState<Budget | null>(null);
  const [daily, setDaily] = useState("");
  const [monthly, setMonthly] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async (body?: object) => {
    try {
      const next: Budget = await callApi("budget", body);
      setData(next);
      setDaily(String(next.limits.daily ?? ""));
      setMonthly(String(next.limits.monthly ?? ""));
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
      {notice && (
        <p role="status" className="text-destructive">
          {notice}
        </p>
      )}
      <Button
        size="sm"
        onClick={() => void load({ daily: asLimit(daily), monthly: asLimit(monthly) })}
      >
        {t("Save limits")}
      </Button>
    </section>
  );
}
