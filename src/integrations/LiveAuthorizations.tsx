import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

interface Authorization {
  id: string;
  tool: string;
  summary: string;
  any_arguments: boolean;
  max_uses: number;
  used: number;
  expires_at: string;
}

export function LiveAuthorizations({ version }: { version: unknown }) {
  const { t } = useI18n();
  const [items, setItems] = useState<Authorization[]>([]);
  const [notice, setNotice] = useState("");
  const load = useCallback(async (revoke?: string) => {
    try {
      if (revoke) await callApi(`actions/authorizations/${revoke}/revoke`, {});
      const result = await callApi("actions/authorizations");
      setItems(result.authorizations ?? []);
      setNotice("");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "request_failed");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, version]);
  if (!items.length && !notice) return null;
  return (
    <section className="grid gap-2 text-sm" aria-label={t("Standing authorizations")}>
      <h4 className="font-semibold">{t("Standing authorizations")}</h4>
      {notice && (
        <p role="status" className="text-destructive">
          {notice}
        </p>
      )}
      {items.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
          <span className="mr-auto break-all">
            {a.tool} · {a.any_arguments ? t("any arguments") : t("exactly these values")} ·{" "}
            {a.summary}
          </span>
          <span>
            {a.used}/{a.max_uses} · {new Date(a.expires_at).toLocaleDateString()}
          </span>
          <Button size="sm" variant="outline" onClick={() => void load(a.id)}>
            {t("Revoke")}
          </Button>
        </div>
      ))}
    </section>
  );
}
