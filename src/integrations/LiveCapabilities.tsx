import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Capability, Need, Status } from "@/domain/capabilities/registry";
import type { CatalogEntry } from "@/domain/capabilities/catalog";
import { parseMcpConfig } from "@/domain/capabilities/mcp-config";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

type Row = Capability & { status: Status };
type Listed = CatalogEntry & { status: string };
interface Overview {
  total: number;
  capabilities: Row[];
  catalog: Listed[];
}
interface Inspection {
  repository: { name: string; license: string | null; language: string | null };
  assessment: { license: string; risks: string[]; strategy: string; complexity: string };
  vulnerabilities?: {
    status: "checked" | "unavailable" | "nothing_to_check";
    checked: number;
    skipped: number;
    affected: { name: string; version: string; count: number; ids: string[] }[];
  };
  source?: {
    status: "scanned" | "unavailable";
    read: number;
    eligible: number;
    partial: boolean;
    findings: { rule: string; path: string; line: number }[];
  };
}

const field = "rounded-md border bg-background p-2 text-sm";
const LABEL: Record<string, string> = {
  not_connected: "Not connected",
  needs_permission: "Needs permission",
  needs_attention: "Needs attention",
  offline: "Service offline",
  degraded: "Degraded",
  ready: "Ready",
  connected: "Connected",
  verified: "Verified",
  unavailable: "Not available yet",
  covered: "Ready",
  needs_setup: "Needs setup",
  missing: "Missing",
  app: "Connect under Actions",
  mcp: "Connect its MCP server",
  none: "Nothing supports this yet",
};
const WORDS: Record<string, string> = {
  compatible: "License allows reuse",
  copyleft: "Copyleft license",
  review: "License needs review",
  none: "No license",
  no_license: "No license: do not copy its code",
  copyleft_license: "Copyleft: copying code would bind this app",
  archived: "Archived by its owner",
  unmaintained: "No change in over a year",
  runs_code_on_install: "Runs code when installed",
  mcp_server: "Connect it as an MCP server",
  separate_container: "Run it as a separate service",
  library: "Use it as a library",
  call_its_api: "Call its API",
  low: "Low",
  medium: "Medium",
  high: "High",
  runs_commands: "Runs system commands",
  builds_code_at_run_time: "Builds code while running",
  long_encoded_text: "Contains long encoded text",
  public_ip_address: "Calls a bare IP address",
  reads_credential_files: "Mentions credential files",
  reads_environment: "Reads environment settings",
  downloads_and_runs: "Downloads a script and runs it",
};

export function LiveCapabilities() {
  const { t } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const [query, setQuery] = useState("");
  const [objective, setObjective] = useState("");
  const [needs, setNeeds] = useState<Need[] | null>(null);
  const [repository, setRepository] = useState("");
  const [audit, setAudit] = useState(false);
  const [readSource, setReadSource] = useState(false);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [config, setConfig] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (q: string) => {
    setData(await callApi("capabilities?q=" + encodeURIComponent(q)));
  }, []);
  const run = useCallback(
    async (work: () => Promise<unknown>) => {
      setBusy(true);
      setMessage("");
      try {
        await work();
      } catch (error) {
        setMessage(t("Not done: {code}", { code: error instanceof Error ? error.message : "" }));
      }
      setBusy(false);
    },
    [t],
  );
  useEffect(() => {
    void run(() => load(""));
  }, [run, load]);

  const importConfig = () =>
    void run(async () => {
      const parsed = parseMcpConfig(config);
      if (!parsed) return setMessage(t("That is not an MCP configuration file."));
      let added = 0;
      // The existing connection endpoint validates each one and seals its token.
      for (const s of parsed.accepted) {
        await callApi("actions/connections", {
          provider: "mcp",
          name: s.name,
          url: s.url,
          token: s.secret ?? "",
        });
        added++;
      }
      setConfig("");
      setMessage(
        t("Added {added}. Refused {refused}: local command servers are not run.", {
          added,
          refused: parsed.refused.length,
        }),
      );
      await load(query);
    });

  return (
    <section className="grid gap-4" aria-label={t("Capabilities and integrations")}>
      <h3 className="font-semibold">{t("Capabilities and integrations")}</h3>
      {message && <p role="status">{message}</p>}

      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () =>
            setNeeds((await callApi("capabilities/analyze", { objective })).needs),
          );
        }}
      >
        <label className="grid gap-1 text-sm">
          {t("What do you want to get done?")}
          <textarea
            className={field}
            rows={2}
            maxLength={2000}
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
          />
        </label>
        <Button type="submit" variant="outline" disabled={busy || !objective.trim()}>
          {t("Check what I can do")}
        </Button>
      </form>
      {needs && (
        <ul className="grid gap-1 text-sm">
          {needs.length === 0 && <li>{t("No special ability recognized in that request.")}</li>}
          {needs.map((n) => (
            <li key={n.ability} className="rounded-md border p-2">
              <strong>{t(n.ability)}</strong>: {t(LABEL[n.status]!)}
              {n.suggestions.map((s) => (
                <span key={s.id} className="block text-muted-foreground">
                  {s.name}: {t(LABEL[s.how]!)}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex gap-2"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => load(query));
        }}
      >
        <input
          className={field + " min-w-0 flex-1"}
          type="search"
          aria-label={t("Search capabilities")}
          placeholder={t("Search capabilities")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={busy}>
          {t("Search")}
        </Button>
      </form>
      {data && (
        <>
          <ul className="grid max-h-80 gap-1 overflow-y-auto text-sm" tabIndex={0}>
            {data.capabilities.map((c) => (
              <li key={c.id} className="rounded-md border p-2">
                <strong>{c.name}</strong> · {t(LABEL[c.status]!)}
                <span className="block text-muted-foreground">{c.description}</span>
              </li>
            ))}
            {data.capabilities.length === 0 && <li>{t("Nothing matches.")}</li>}
          </ul>
          <details>
            <summary className="cursor-pointer text-sm">{t("Integration catalog")}</summary>
            <ul className="mt-2 grid gap-1 text-sm">
              {data.catalog.map((i) => (
                <li key={i.id} className="rounded-md border p-2">
                  <details>
                    <summary className="cursor-pointer">
                      <strong>{i.name}</strong> · {t(LABEL[i.status]!)}
                    </summary>
                    <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-muted-foreground">
                      <dt>{t("Category")}</dt>
                      <dd>{t(i.category)}</dd>
                      <dt>{t("What it does")}</dt>
                      <dd>{t(i.enables)}</dd>
                      <dt>{t("How to connect")}</dt>
                      <dd>{t(LABEL[i.how]!)}</dd>
                      <dt>{t("Your actions with it")}</dt>
                      <dd>
                        {data.capabilities
                          .filter((c) => `${c.name} ${c.description}`.toLowerCase().includes(i.id))
                          .map((c) => c.name)
                          .join(", ") || t("none")}
                      </dd>
                    </dl>
                  </details>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}

      <details>
        <summary className="cursor-pointer text-sm">{t("Import an MCP configuration")}</summary>
        <div className="mt-2 grid gap-2">
          <textarea
            className={field + " font-mono"}
            rows={4}
            aria-label={t("MCP configuration JSON")}
            spellCheck={false}
            autoComplete="off"
            value={config}
            onChange={(e) => setConfig(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            disabled={busy || !config.trim()}
            onClick={importConfig}
          >
            {t("Add these servers")}
          </Button>
        </div>
      </details>

      <details>
        <summary className="cursor-pointer text-sm">{t("Check a GitHub repository")}</summary>
        <form
          className="mt-2 grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () =>
              setInspection(
                await callApi("capabilities/repository", {
                  repository,
                  vulnerabilities: audit,
                  source: readSource,
                }),
              ),
            );
          }}
        >
          <input
            className={field}
            aria-label={t("Repository as owner/name")}
            placeholder="owner/name"
            value={repository}
            onChange={(e) => setRepository(e.target.value)}
          />
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={audit} onChange={(e) => setAudit(e.target.checked)} />
            {t("Also check known vulnerabilities (sends package names to osv.dev)")}
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={readSource}
              onChange={(e) => setReadSource(e.target.checked)}
            />
            {t("Also search the source for risky patterns")}
          </label>
          <Button type="submit" variant="outline" disabled={busy || !repository.trim()}>
            {t("Inspect without running it")}
          </Button>
        </form>
        {inspection && (
          <ul className="mt-2 text-sm">
            <li>
              <strong>{inspection.repository.name}</strong> ·{" "}
              {inspection.repository.license ?? t("No license")}
            </li>
            <li>{t(WORDS[inspection.assessment.strategy]!)}</li>
            <li>
              {t("Integration effort: {level}", {
                level: t(WORDS[inspection.assessment.complexity]!),
              })}
            </li>
            {inspection.assessment.risks.map((r) => (
              <li key={r}>{t(WORDS[r]!)}</li>
            ))}
            {inspection.vulnerabilities && (
              <>
                <li>
                  {inspection.vulnerabilities.status === "unavailable"
                    ? t("The vulnerability database did not answer. Nothing was checked.")
                    : t(
                        "Direct packages checked: {checked}, skipped: {skipped}, with known problems: {affected}.",
                        {
                          checked: inspection.vulnerabilities.checked,
                          skipped: inspection.vulnerabilities.skipped,
                          affected: inspection.vulnerabilities.affected.length,
                        },
                      )}
                </li>
                {inspection.vulnerabilities.affected.map((a) => (
                  <li key={a.name}>
                    {a.name} {a.version}: {a.ids.join(", ")}
                    {a.count > a.ids.length && " …"}
                  </li>
                ))}
              </>
            )}
            {inspection.source?.status === "unavailable" && (
              <li>{t("The source could not be read. Nothing was searched.")}</li>
            )}
            {inspection.source?.status === "scanned" && (
              <>
                <li>
                  {t("Source files read: {read} of {eligible}.", {
                    read: inspection.source.read,
                    eligible: inspection.source.eligible,
                  })}
                </li>
                {inspection.source.findings.map((f) => (
                  <li key={f.rule + f.path} className="break-all">
                    {t(WORDS[f.rule]!)}: {f.path}:{f.line}
                  </li>
                ))}
                <li>
                  {t("This is a pattern search, not an audit. It cannot show that code is safe.")}
                </li>
              </>
            )}
          </ul>
        )}
      </details>
    </section>
  );
}
