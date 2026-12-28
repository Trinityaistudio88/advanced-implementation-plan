import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { LiveAutomation } from "./LiveAutomation";

type Plan = { id: string; title: string; status: string; scope: string; specialist: string };
type Item = { id: string; title: string; completed_at: string | null; due_at: string | null };
type Snapshot = { plans: Plan[]; items: Item[]; due: Item[] };
async function call(path: string, data?: object) {
  const response = await fetch("/v1/" + path, {
    credentials: "same-origin",
    cache: "no-store",
    ...(data ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.code === "string" ? result.code : "request_failed");
  return result;
}
export function LiveWorkspace() {
  const { t } = useI18n();
  const [state, setState] = useState<"loading" | "unavailable" | "signedout" | "inactive" | "ready">("loading");
  const [paused, setPaused] = useState(false);
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>({ plans: [], items: [], due: [] });
  const [command, setCommand] = useState("");
  const [scope, setScope] = useState("personal");
  const [due, setDue] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [model, setModel] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  async function refresh() {
    try {
      const me = await call("me");
      setPaused(Boolean(me.paused));
      if (!me.tier || me.paused) { setState("inactive"); return; }
      const [operations, intelligence] = await Promise.all([call("operations"), call("intelligence")]);
      setSnapshot(operations); setModel(intelligence.model); setState("ready");
    } catch (e) {
      setState(e instanceof Error && e.message === "authentication_required" ? "signedout" : "unavailable");
    }
  }
  useEffect(() => { void refresh(); }, []);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "request_failed"); } finally { setBusy(false); }
  }
  return (
    <section className="surface mb-6 grid gap-4 p-5" aria-label={t("Live workspace")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-semibold">{t("Live workspace")}</h2><p className="text-sm text-muted-foreground">{t("Secure server-backed actions, separate from the demonstration.")}</p></div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(refresh)}>{t("Refresh")}</Button>
      </div>
      {state === "loading" && <p role="status">{t("Checking secure workspace…")}</p>}
      {state === "unavailable" && <p role="status">{t("Live backend unavailable. No action was executed.")}</p>}
      {state === "inactive" && <p role="status">{t("An active license and unpaused workspace are required.")}</p>}
      {(state === "ready" || state === "inactive") && <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => void run(async () => { await call("guardian/pause", { paused: !paused }); setAnswer(""); await refresh(); })}>{paused ? t("Resume workspace") : t("Pause workspace")}</Button>
        <Button variant="outline" disabled={busy} onClick={() => void run(async () => { await call("auth/logout", {}); setAnswer(""); setQuestion(""); setSnapshot({ plans: [], items: [], due: [] }); setState("signedout"); })}>{t("Sign out")}</Button>
      </div>}
      {state === "signedout" && <div className="grid gap-2 sm:grid-cols-2">
        <Input type="email" aria-label={t("Email")} value={email} onChange={e => setEmail(e.target.value)} placeholder={t("Email")} />
        <Button disabled={busy || !email} onClick={() => void run(async () => { await call("auth/request", { email }); setMessage(t("Check your email for the access code.")); })}>{t("Request access code")}</Button>
        <Input type="password" autoComplete="one-time-code" aria-label={t("Access code")} value={token} onChange={e => setToken(e.target.value)} placeholder={t("Access code")} />
        <Button disabled={busy || !token} onClick={() => void run(async () => { await call("auth/consume", { token }); setToken(""); await refresh(); })}>{t("Sign in")}</Button>
      </div>}
      {state === "ready" && <>
        <div className="grid gap-2">
          <h3 className="font-semibold">{t("Plan an action")}</h3>
          <Input value={command} onChange={e => setCommand(e.target.value)} aria-label={t("Command")} placeholder={t("Task: prepare tomorrow's agenda")} maxLength={400} />
          <div className="flex flex-wrap gap-2">
            <select className="rounded-md border bg-background p-2 text-sm" aria-label={t("Workspace scope")} value={scope} onChange={e => setScope(e.target.value)}><option value="personal">{t("Personal")}</option><option value="business">{t("Business")}</option></select>
            <Input className="max-w-64" type="datetime-local" aria-label={t("Due date")} value={due} onChange={e => setDue(e.target.value)} />
            <Button disabled={busy || !command.trim()} onClick={() => void run(async () => { await call("operations/plan", { requestId: crypto.randomUUID(), command, scope, dueAt: due ? new Date(due).toISOString() : null }); setCommand(""); await refresh(); })}>{t("Create plan")}</Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("Use Task:, Goal: or Reminder:. Reminders require a due date.")}</p>
        </div>
        {snapshot.plans.filter(p => p.status === "pending").map(p => <div key={p.id} className="rounded-lg border p-3"><p>{p.title}</p><p className="text-xs text-muted-foreground">{p.scope} · {p.specialist}</p><div className="mt-2 flex gap-2">
          <Button disabled={busy} size="sm" onClick={() => void run(async () => { await call("operations/decision", { id: p.id, approve: true }); await refresh(); })}>{t("Approve")}</Button>
          <Button disabled={busy} size="sm" variant="outline" onClick={() => void run(async () => { await call("operations/decision", { id: p.id, approve: false }); await refresh(); })}>{t("Reject")}</Button>
        </div></div>)}
        {snapshot.due.length > 0 && <div role="status"><h3 className="font-semibold">{t("Due now")}</h3>{snapshot.due.map(item => <p key={item.id}>{item.title}</p>)}</div>}
        <h3 className="font-semibold">{t("Saved tasks and goals")}</h3>
        {snapshot.items.map(item => <div key={item.id} className="flex items-center justify-between gap-3 border-b py-2"><p>{item.title}</p>{item.completed_at ? <span className="text-xs">{t("Completed")}</span> : <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { await call("operations/complete", { id: item.id }); await refresh(); })}>{t("Mark complete")}</Button>}</div>)}
        <LiveAutomation />
        <h3 className="font-semibold">{t("Live intelligence")}</h3>
        {model ? <><p className="text-sm text-muted-foreground">{model}</p><Input aria-label={t("Ask a question")} value={question} onChange={e => setQuestion(e.target.value)} maxLength={6000} />
          <Button disabled={busy || !question.trim()} onClick={() => void run(async () => { const r = await call("intelligence/chat", { requestId: crypto.randomUUID(), prompt: question }); setAnswer(r.text); })}>{t("Send")}</Button>
          {answer && <><p className="whitespace-pre-wrap text-sm">{answer}</p><Button variant="outline" disabled={busy} onClick={() => { if ("speechSynthesis" in window) { window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(answer)); } }}>{t("Read answer aloud")}</Button></>}
        </> : <p className="text-sm text-muted-foreground">{t("No authorized inference service configured.")}</p>}
      </>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
