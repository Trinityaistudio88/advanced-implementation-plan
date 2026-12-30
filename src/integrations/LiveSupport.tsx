import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n";
import type { Problem } from "@/domain/success";
import { callApi } from "./api";

type Overview = {
  problems: Problem[];
  steps: { id: string; title: string; done: boolean }[];
  contact: string | null;
};

/** Setup checklist, what is wrong right now, and a support question box. */
export function LiveSupport() {
  const { t } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function load() {
    try {
      setData(await callApi("success"));
      setFailed(false);
    } catch {
      setData(null);
      setFailed(true);
    }
  }
  useEffect(() => void load(), []);
  if (!data)
    return (
      <div className="grid gap-2">
        <p role="status">
          {failed ? t("Could not load system diagnostics") : t("Loading system diagnostics")}
        </p>
        {failed ? (
          <Button size="sm" variant="outline" onClick={() => void load()}>
            {t("Try again")}
          </Button>
        ) : null}
      </div>
    );
  const left = data.steps.filter((s) => !s.done).length;

  return (
    <div className="grid gap-3 rounded-lg border p-3 text-sm">
      <h3 className="font-semibold">{t("Setup and support")}</h3>
      {left > 0 && (
        <details open>
          <summary className="cursor-pointer">{t("Setup steps left: {n}", { n: left })}</summary>
          <ul className="mt-2 grid gap-1">
            {data.steps.map((s) => (
              <li key={s.id} className={s.done ? "text-muted-foreground" : "font-medium"}>
                {s.done ? "✓" : "○"} {t(s.title)}
                <span className="sr-only"> — {s.done ? t("done") : t("not done")}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {data.problems.length === 0 ? (
        <p role="status">{t("No problems found.")}</p>
      ) : (
        <ul className="grid gap-2">
          {data.problems.map((p) => (
            <li key={p.code} className="rounded-md border p-2">
              <p className="font-medium">
                {t(p.problem)} {p.detail && <span className="break-all">({p.detail})</span>}
              </p>
              <p className="text-muted-foreground">{t(p.fix)}</p>
            </li>
          ))}
        </ul>
      )}
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void load()}>
        {t("Check again")}
      </Button>
      <Textarea
        aria-label={t("Ask support")}
        placeholder={t("Ask support")}
        maxLength={2000}
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
      />
      <Button
        size="sm"
        disabled={busy || !question.trim()}
        onClick={async () => {
          setBusy(true);
          setReply("");
          try {
            const r = await callApi("success/ask", { requestId: crypto.randomUUID(), question });
            setReply(r.text);
          } catch (e) {
            setReply(
              t("Support answer unavailable.") + " " + (e instanceof Error ? e.message : ""),
            );
          }
          setBusy(false);
        }}
      >
        {t("Send question")}
      </Button>
      {reply && (
        <p role="status" className="whitespace-pre-wrap">
          {reply}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          "Support answers are written by AI from your workspace's status. Each uses one request.",
        )}{" "}
        {data.contact && (
          <a className="underline" href={`mailto:${data.contact}`}>
            {data.contact}
          </a>
        )}
      </p>
    </div>
  );
}
