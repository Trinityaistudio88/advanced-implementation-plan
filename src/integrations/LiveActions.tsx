import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { parseSteps } from "@/domain/actions/registry";
import { useI18n } from "@/i18n";
import { callApi } from "./api";
import { LiveAuthorizations } from "./LiveAuthorizations";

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
  connections: {
    id: string;
    kind: string;
    name: string;
    url: string;
    status: string;
    tools: McpTool[];
    last_success_id: string | null;
    last_success_at: string | null;
  }[];
  watches: { id: string; url: string; cadence_hours: number }[];
  providers: {
    id: string;
    label: string;
    setup: string;
    operations: { name: string; required: string[]; effect?: "read" | "change" }[];
  }[];
  localServers?: string[];
  googleAvailable: boolean;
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
  ready: "Configured",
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
  const [integrationQuery, setIntegrationQuery] = useState("");
  const [provider, setProvider] = useState("mcp");
  const [spec, setSpec] = useState("");
  const [local, setLocal] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const [tokens, setTokens] = useState<Record<string, string>>({});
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
    (c.status === "ready" ? c.tools : [])
      .filter((x) => x.enabled)
      .map((x) => ({
        key: `${c.id}|${x.name}`,
        label: `${c.name}: ${x.name}`,
        tool: c.kind === "mcp" ? "mcp.call" : "app.call",
        // A starting point with the required argument names already filled in.
        template: JSON.stringify(
          Object.fromEntries(
            (
              data.providers.find((p) => p.id === c.kind)?.operations.find((o) => o.name === x.name)
                ?.required ?? []
            ).map((k) => [k, ""]),
          ),
          null,
          1,
        ),
      })),
  );
  const fields =
    provider === "mcp" || provider === "hermes"
      ? (["name", "url", "token"] as const)
      : provider === "local"
        ? (["name"] as const)
        : (["name", "token"] as const);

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
        {data.canWrite && (
          <Button
            variant="outline"
            disabled={busy || !url.trim()}
            onClick={() => void post("/watches", { url, cadenceHours: 24 })}
          >
            {t("Watch it daily for changes")}
          </Button>
        )}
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

      {data.watches.map((w) => (
        <p key={w.id} className="flex items-center justify-between gap-2 text-sm">
          <span className="break-all">
            {t("Watching")}: {w.url}
          </span>
          <Button size="sm" variant="ghost" onClick={() => void post(`/watches/${w.id}/remove`)}>
            {t("Stop watching")}
          </Button>
        </p>
      ))}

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
              {a.status === "awaiting_approval" && a.risk <= 3 && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(t("Allow this without asking, up to 10 times for 7 days?")))
                      return;
                    void run(async () => {
                      const base = `actions/${a.id}`;
                      await callApi(`${base}/authorize`, { digest: a.digest, uses: 10, days: 7 });
                      return callApi(`${base}/approve`, { digest: a.digest });
                    });
                  }}
                >
                  {t("Approve and allow again")}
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
              {[
                "completed",
                "completed_with_limitations",
                "failed",
                "cancelled",
                "expired",
              ].includes(a.status) && (
                <Button size="sm" variant="ghost" onClick={() => void post(`/${a.id}/delete`)}>
                  {t("Delete")}
                </Button>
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
          {t("Connected apps and tool servers")}
        </summary>
        <div className="mt-3 grid gap-3 text-sm">
          {!!skipped.length && (
            <p role="status">
              {t("Not offered from this description: {list}", { list: skipped.join(", ") })}
            </p>
          )}
          {data.connections.map((c) => (
            <div key={c.id} className="rounded-lg border p-3">
              <p className="font-medium">
                {c.name} · {label(c.status)}
              </p>
              <p className="text-xs text-muted-foreground">
                {c.last_success_at
                  ? t("Successful execution evidence") +
                    ": " +
                    new Date(c.last_success_at).toLocaleString()
                  : t("No successful execution evidence for the current configuration.")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("Enabled tools")}: {c.tools.filter((tool) => tool.enabled).length}/
                {c.tools.length}
              </p>
              {c.status === "ready" &&
                c.tools.some((tool) => tool.enabled && tool.mode === "read") && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || stopped}
                    onClick={() => {
                      const read = c.tools.find((tool) => tool.enabled && tool.mode === "read");
                      const target = enabled.find((x) => x.key === c.id + "|" + read?.name);
                      if (target) {
                        setCall({ target: target.key, args: target.template });
                        document
                          .getElementById("live-action-input")
                          ?.scrollIntoView({ block: "nearest" });
                      }
                    }}
                  >
                    {t("Prepare read-only action")}
                  </Button>
                )}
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
                    {/* App operations have a fixed effect; only tool servers are classified. */}
                    {(c.kind === "mcp" || tool.mode === "read") && (
                      <option value="read">{t("Only reads")}</option>
                    )}
                    {(c.kind === "mcp" || tool.mode === "change") && (
                      <option value="change">{t("Can change things")}</option>
                    )}
                  </select>
                </div>
              ))}
              {c.status === "error" && c.kind !== "google" && (
                <div className="mt-2 flex gap-2">
                  <Input
                    type="password"
                    autoComplete="off"
                    aria-label={t("New access token for {name}", { name: c.name })}
                    placeholder={t("New access token")}
                    value={tokens[c.id] ?? ""}
                    onChange={(e) => setTokens({ ...tokens, [c.id]: e.target.value })}
                  />
                  <Button
                    size="sm"
                    disabled={busy || !tokens[c.id]}
                    onClick={() => {
                      void post(`/connections/${c.id}/reconnect`, { token: tokens[c.id] });
                      setTokens({ ...tokens, [c.id]: "" });
                    }}
                  >
                    {t("Reconnect")}
                  </Button>
                </div>
              )}
              <div className="mt-2 flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void post(`/connections/${c.id}/refresh`)}
                >
                  {t("Refresh")}
                </Button>
                {c.kind === "mcp" && c.url.startsWith("https://") && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const result = await callApi(`actions/connections/${c.id}/signin`, {});
                        window.location.assign(result.url);
                      })
                    }
                  >
                    {t("Sign in")}
                  </Button>
                )}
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
          {data.googleAvailable && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await callApi("actions/oauth/google/start", {});
                  window.location.assign(result.url);
                })
              }
            >
              {t("Connect Google")}
            </Button>
          )}
          <section className="grid gap-2 rounded-lg border p-3">
            <h4 className="font-medium">{t("Integration directory")}</h4>
            <Input
              value={integrationQuery}
              onChange={(e) => setIntegrationQuery(e.target.value)}
              aria-label={t("Search integrations")}
              placeholder={t("Search integrations")}
            />
            {data.providers
              .filter(
                (p) =>
                  p.id !== "google" &&
                  [p.label, p.id, p.setup]
                    .join(" ")
                    .toLowerCase()
                    .includes(integrationQuery.trim().toLowerCase()),
              )
              .map((p) => (
                <div className="flex flex-wrap justify-between gap-2 border-b py-2" key={p.id}>
                  <div className="min-w-0">
                    <p className="font-medium">{p.label}</p>
                    <p className="text-xs text-muted-foreground">{t(p.setup)}</p>
                    <p className="text-xs">
                      {t("Configured connections")}:{" "}
                      {data.connections.filter((c) => c.kind === p.id).length} ·{" "}
                      {t("Available operations")}: {p.operations.length}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setProvider(p.id);
                      setServer({ name: p.label, url: "", token: "" });
                      document
                        .getElementById("live-connection-form")
                        ?.scrollIntoView({ block: "nearest" });
                    }}
                  >
                    {t("Set up integration")}
                  </Button>
                </div>
              ))}
          </section>
          <select
            id="live-connection-form"
            className="rounded-md border bg-background p-2"
            aria-label={t("App to connect")}
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value);
              setServer({ name: "", url: "", token: "" });
            }}
          >
            <option value="mcp">{t("Tool server (MCP)")}</option>
            <option value="openapi">{t("API description (OpenAPI)")}</option>
            <option value="hermes">Hermes Agent</option>
            {!!data.localServers?.length && (
              <option value="local">{t("Program on your server")}</option>
            )}
            {data.providers
              .filter((p) => p.id !== "google")
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
          </select>
          {provider === "openapi" && (
            <textarea
              className="rounded-md border bg-background p-2 font-mono text-xs"
              rows={5}
              spellCheck={false}
              aria-label={t("OpenAPI description (JSON or YAML)")}
              placeholder={t("OpenAPI description (JSON or YAML)")}
              value={spec}
              onChange={(e) => setSpec(e.target.value)}
            />
          )}
          {provider === "local" && (
            <select
              className="rounded-md border bg-background p-2"
              aria-label={t("Program on your server")}
              value={local}
              onChange={(e) => setLocal(e.target.value)}
            >
              <option value="">{t("Program on your server")}</option>
              {data.localServers?.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          )}
          {!["mcp", "openapi", "hermes", "local"].includes(provider) && (
            <p className="text-xs text-muted-foreground">
              {t(data.providers.find((p) => p.id === provider)?.setup ?? "")}
            </p>
          )}
          {fields.map((field) => {
            const text = {
              name: t("Connection name"),
              url: t("Server address (https)"),
              token: t("Access token"),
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
            disabled={
              busy ||
              (provider === "mcp"
                ? !server.name.trim() || !server.url.trim()
                : provider === "openapi"
                  ? !server.name.trim() || !spec.trim()
                  : provider === "local"
                    ? !server.name.trim() || !local
                    : !server.token.trim() || (provider === "hermes" && !server.url.trim()))
            }
            onClick={() =>
              void run(async () => {
                // An app's own name is a good enough default.
                const name =
                  server.name.trim() || data.providers.find((p) => p.id === provider)?.label;
                const saved = await callApi("actions/connections", {
                  ...server,
                  name,
                  provider,
                  ...(provider === "openapi" ? { spec } : {}),
                  ...(provider === "local" ? { server: local } : {}),
                });
                setSkipped(saved.skipped ?? []);
                setSpec("");
                setServer({ name: "", url: "", token: "" });
              })
            }
          >
            {t("Connect")}
          </Button>
          {enabled.length > 0 && (
            <>
              <select
                className="rounded-md border bg-background p-2"
                id="live-action-input"
                aria-label={t("Tool")}
                value={call.target}
                onChange={(e) =>
                  setCall({
                    target: e.target.value,
                    args: enabled.find((x) => x.key === e.target.value)?.template ?? "{}",
                  })
                }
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
                disabled={busy || stopped || !enabled.some((x) => x.key === call.target)}
                onClick={() =>
                  void submit(enabled.find((x) => x.key === call.target)!.tool, () => {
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
      <LiveAuthorizations version={data.actions} />
    </div>
  );
}
