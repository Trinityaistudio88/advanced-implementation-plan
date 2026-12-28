import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { parseSteps } from "@/domain/actions/registry";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

type Action = {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  risk: number;
  digest: string;
  status: string;
  code: string | null;
};
type McpTool = { name: string; description: string; enabled: boolean; mode: "read" | "change" };
type Overview = {
  control: { stopped: boolean; autonomy: string };
  canWrite: boolean;
  actions: Action[];
  connections: { id: string; name: string; status: string; tools: McpTool[] }[];
};
type Evidence = { id: string; kind: string; content: string | null };

const LABELS: Record<string, string> = {
  awaiting_approval: "Awaiting approval",
  queued: "Queued",
  executing: "Working",
  completed: "Completed",
  completed_with_limitations: "Completed, confirmed by you",
  failed: "Failed",
  outcome_uncertain: "Outcome unknown, needs your decision",
  cancelled: "Cancelled",
  expired: "Expired",
  pending: "Connecting",
  ready: "Connected",
  error: "Connection failed",
};

export function LiveActions() {
  const { t } = useI18n();
  const label = (k: string) => (LABELS[k] ? t(LABELS[k]) : k);
  const [data, setData] = useState<Overview | null>(null);
  const [open, setOpen] = useState<{ id: string; evidence: Evidence[] } | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [steps, setSteps] = useState("");
  const [expect, setExpect] = useState("");
  const [server, setServer] = useState({ name: "", url: "", token: "" });
  const [call, setCall] = useState({ target: "", args: "{}" });

  const refresh = useCallback(async () => setData(await callApi("actions")), []);
  const run = useCallback(
    async (work: () => Promise<unknown>) => {
      setBusy(true);
      setNotice("");
      try {
        await work();
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "request_failed");
      }
      await refresh().catch(() => setNotice("request_failed"));
      setBusy(false);
    },
    [refresh],
  );
  useEffect(() => void run(async () => {}), [run]);
  const active =
    (data?.actions.some((a) => a.status === "queued" || a.status === "executing") ?? false) ||
    (data?.connections.some((c) => c.status === "pending") ?? false);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void refresh().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [active, refresh]);

  if (!data)
    return (
      <p role="status" className="text-sm">
        {notice || t("Loading actions…")}
      </p>
    );
  const post = (path: string, body: object = {}) => run(() => callApi("actions" + path, body));
  const submit = (tool: string, input: () => object) =>
    run(() => callApi("actions", { requestId: crypto.randomUUID(), tool, input: input() }));
  const stopped = data.control.stopped;
  const enabled = data.connections.flatMap((c) =>
    c.tools
      .filter((x) => x.enabled)
      .map((x) => ({ key: `${c.id}|${x.name}`, label: `${c.name}: ${x.name}` })),
  );

  return (
    <div className="grid gap-4 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t("Actions")}</h3>
        <Button
          size="sm"
          variant={stopped ? "default" : "destructive"}
          onClick={() => void post("/stop", { stopped: !stopped })}
        >
          {stopped ? t("Allow actions again") : t("Stop all actions")}
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={data.control.autonomy === "read_automatically"}
          onChange={(e) =>
            void post("/autonomy", {
              autonomy: e.target.checked ? "read_automatically" : "ask_always",
            })
          }
        />
        {t("Run read-only actions without asking")}
      </label>
      {notice && <p role="alert">{notice}</p>}

      <Input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        aria-label={t("Web address")}
        placeholder="https://"
        inputMode="url"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy || stopped || !url.trim()}
          onClick={() => void submit("browser.read", () => ({ url }))}
        >
          {t("Read this page")}
        </Button>
      </div>
      {data.canWrite && (
        <details>
          <summary className="cursor-pointer font-medium">
            {t("Fill in a form on that page")}
          </summary>
          <div className="mt-2 grid gap-2">
            <Textarea
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              aria-label={t("Steps")}
              placeholder={"fill #name Ada\nclick button[type=submit]"}
            />
            <Input
              value={expect}
              onChange={(e) => setExpect(e.target.value)}
              aria-label={t("Text that proves it worked")}
              placeholder={t("Text that proves it worked")}
            />
            <Button
              disabled={busy || stopped || !url.trim() || !steps.trim() || !expect.trim()}
              onClick={() =>
                void submit("browser.act", () => ({
                  url,
                  expectText: expect,
                  steps: parseSteps(steps),
                }))
              }
            >
              {t("Request this action")}
            </Button>
          </div>
        </details>
      )}

      <ul className="grid gap-3">
        {data.actions.map((a) => (
          <li key={a.id} className="rounded-lg border p-3 text-sm">
            <p className="font-medium">
              {a.tool} · {label(a.status)}
              {a.code ? ` · ${a.code}` : ""}
            </p>
            {/* The exact values that an approval will cover. */}
            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all text-xs">
              {JSON.stringify(a.input, null, 1)}
            </pre>
            <div className="mt-2 flex flex-wrap gap-2">
              {a.status === "awaiting_approval" && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    const high = a.risk >= 4;
                    if (high && !window.confirm(t("This cannot be undone. Continue?"))) return;
                    void post(`/${a.id}/approve`, {
                      digest: a.digest,
                      ...(high ? { confirm: "CONFIRM" } : {}),
                    });
                  }}
                >
                  {t("Approve")}
                </Button>
              )}
              {["awaiting_approval", "queued", "executing"].includes(a.status) && (
                <Button size="sm" variant="outline" onClick={() => void post(`/${a.id}/cancel`)}>
                  {t("Cancel")}
                </Button>
              )}
              {a.status === "outcome_uncertain" && (
                <>
                  <Button
                    size="sm"
                    onClick={() => void post(`/${a.id}/reconcile`, { happened: true })}
                  >
                    {t("I checked: it happened")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void post(`/${a.id}/reconcile`, { happened: false })}
                  >
                    {t("I checked: it did not")}
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void run(async () =>
                    setOpen(
                      open?.id === a.id
                        ? null
                        : { id: a.id, evidence: (await callApi("actions/" + a.id)).evidence },
                    ),
                  )
                }
              >
                {open?.id === a.id ? t("Hide evidence") : t("Evidence")}
              </Button>
            </div>
            {open?.id === a.id &&
              open.evidence.map((e) =>
                e.kind === "screenshot" ? (
                  <img
                    key={e.id}
                    src={"/v1/actions/evidence/" + e.id}
                    alt={t("Screenshot of the result")}
                    className="mt-2 w-full rounded border"
                  />
                ) : (
                  <pre
                    key={e.id}
                    className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs"
                  >
                    {e.content}
                  </pre>
                ),
              )}
          </li>
        ))}
      </ul>

      <details>
        <summary className="cursor-pointer font-medium">
          {t("Connected tool servers (MCP)")}
        </summary>
        <div className="mt-3 grid gap-3 text-sm">
          {data.connections.map((c) => (
            <div key={c.id} className="rounded-lg border p-3">
              <p className="font-medium">
                {c.name} · {label(c.status)}
              </p>
              {c.tools.map((tool) => (
                <div key={tool.name} className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="flex-1 break-all" title={tool.description}>
                    {tool.name}
                  </span>
                  <select
                    className="rounded-md border bg-background p-1"
                    aria-label={t("Permission for {name}", { name: tool.name })}
                    value={tool.enabled ? tool.mode : "off"}
                    onChange={(e) =>
                      void post(`/connections/${c.id}/tools`, {
                        tool: tool.name,
                        enabled: e.target.value !== "off",
                        mode: e.target.value === "read" ? "read" : "change",
                      })
                    }
                  >
                    <option value="off">{t("Off")}</option>
                    <option value="read">{t("Only reads")}</option>
                    <option value="change">{t("Can change things")}</option>
                  </select>
                </div>
              ))}
              <div className="mt-2 flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void post(`/connections/${c.id}/refresh`)}
                >
                  {t("Refresh")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void post(`/connections/${c.id}/disconnect`)}
                >
                  {t("Disconnect")}
                </Button>
              </div>
            </div>
          ))}
          {(["name", "url", "token"] as const).map((field) => {
            const text = {
              name: t("Server name"),
              url: t("Server address (https)"),
              token: t("Access token (optional)"),
            }[field];
            return (
              <Input
                key={field}
                type={field === "token" ? "password" : "text"}
                autoComplete="off"
                value={server[field]}
                onChange={(e) => setServer({ ...server, [field]: e.target.value })}
                aria-label={text}
                placeholder={text}
              />
            );
          })}
          <Button
            disabled={busy || !server.name.trim() || !server.url.trim()}
            onClick={() =>
              void run(async () => {
                await callApi("actions/connections", server);
                setServer({ name: "", url: "", token: "" });
              })
            }
          >
            {t("Connect server")}
          </Button>
          {enabled.length > 0 && (
            <>
              <select
                className="rounded-md border bg-background p-2"
                aria-label={t("Tool")}
                value={call.target}
                onChange={(e) => setCall({ ...call, target: e.target.value })}
              >
                <option value="">{t("Tool")}</option>
                {enabled.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
              <Textarea
                value={call.args}
                onChange={(e) => setCall({ ...call, args: e.target.value })}
                aria-label={t("Tool arguments (JSON)")}
              />
              <Button
                disabled={busy || stopped || !call.target}
                onClick={() =>
                  void submit("mcp.call", () => {
                    const [connectionId, tool] = call.target.split("|");
                    return { connectionId, tool, arguments: JSON.parse(call.args) };
                  })
                }
              >
                {t("Request this action")}
              </Button>
            </>
          )}
        </div>
      </details>
    </div>
  );
}
