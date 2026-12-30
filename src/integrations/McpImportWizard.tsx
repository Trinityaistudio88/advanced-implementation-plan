import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  MCP_IMPORT_CHARACTERS,
  parseMcpConfig,
  type ImportRefusal,
} from "@/domain/capabilities/mcp-config";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

type Review = NonNullable<ReturnType<typeof parseMcpConfig>>;
type Outcome = { name: string; status: "saved" | "exists" | "uncertain" | "not_attempted" };
const REASON: Record<ImportRefusal, string> = {
  local_command: "Local commands are not run",
  invalid_url: "Requires a public HTTPS URL without a query or fragment",
  unsupported_configuration: "Unsupported server settings",
  unsupported_auth: "Only a literal bearer token is supported",
  invalid_name: "Invalid connection name",
  duplicate_entry: "Duplicate connection entry",
  disabled_entry: "Disabled in the supplied configuration",
};

export function McpImportWizard({ onChanged }: { onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const [config, setConfig] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  function inspect() {
    const parsed = parseMcpConfig(config);
    setError(!parsed);
    setOutcomes([]);
    if (!parsed) return;
    // Hide credentials after local parsing. They remain only in the short-lived review state.
    setConfig("");
    setReview(parsed);
    setSelected(parsed.accepted.map((_, index) => index));
  }
  function reset() {
    setConfig("");
    setReview(null);
    setSelected([]);
    setError(false);
  }
  async function connect() {
    if (lock.current || !review || !selected.length) return;
    lock.current = true;
    setBusy(true);
    const chosen = review.accepted.filter((_, index) => selected.includes(index));
    const result: Outcome[] = [];
    let stop = false;
    reset();
    try {
      for (const server of chosen) {
        if (stop) {
          result.push({ name: server.name, status: "not_attempted" });
          continue;
        }
        try {
          const reply = await callApi("actions/connections", {
            provider: "mcp",
            name: server.name,
            url: server.url,
            token: server.secret ?? "",
            importReview: true,
          });
          // Only the existing pending-connection response confirms admission.
          if (reply.code !== "pending" || typeof reply.id !== "string") throw Error("unconfirmed");
          result.push({ name: server.name, status: "saved" });
        } catch (e) {
          if (e instanceof Error && e.message === "connection_exists")
            result.push({ name: server.name, status: "exists" });
          else {
            result.push({ name: server.name, status: "uncertain" });
            stop = true;
          }
        }
        setOutcomes([...result]);
      }
    } finally {
      setOutcomes(result);
      try {
        await onChanged();
      } catch {
        /* saving evidence is independent of refresh */
      }
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="mt-2 grid gap-3" aria-label={t("MCP connection import")}>
      {!review && !busy && (
        <>
          <p className="text-xs text-muted-foreground">
            {t(
              "Paste up to 20 remote MCP servers. Review connections before saving them. Do not include passwords or credentials in URLs.",
            )}
          </p>
          <textarea
            className="rounded-md border bg-background p-2 text-sm font-mono"
            rows={4}
            maxLength={MCP_IMPORT_CHARACTERS}
            aria-label={t("MCP configuration JSON")}
            spellCheck={false}
            autoComplete="off"
            value={config}
            onChange={(e) => {
              setConfig(e.target.value);
              setError(false);
            }}
          />
          <Button variant="outline" disabled={!config.trim()} onClick={inspect}>
            {t("Review connections")}
          </Button>
          {error && <p role="alert">{t("The configuration is invalid, empty or too large.")}</p>}
        </>
      )}
      {review && (
        <>
          <p className="text-sm">
            {t(
              "Select the servers to save. Tool access stays disabled until you discover and approve tools separately.",
            )}
          </p>
          <div className="grid gap-2">
            {review.accepted.map((server, index) => (
              <label key={index} className="flex gap-2 rounded-lg border p-3">
                <input
                  type="checkbox"
                  checked={selected.includes(index)}
                  onChange={(e) =>
                    setSelected((old) =>
                      e.target.checked ? [...old, index] : old.filter((i) => i !== index),
                    )
                  }
                />
                <span className="min-w-0">
                  <strong>{server.name}</strong>
                  <span className="block break-all text-xs text-muted-foreground">
                    {server.url}
                  </span>
                  <span className="block text-xs">
                    {server.secret
                      ? t("Bearer token supplied (hidden)")
                      : t("No credential supplied")}
                  </span>
                </span>
              </label>
            ))}
            {review.refused.map((row, index) => (
              <p key={index} className="text-sm text-muted-foreground">
                {row.name || t("Unnamed server")}: {t(REASON[row.reason])}
              </p>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!selected.length} onClick={() => void connect()}>
              {t("Save selected connections")} ({selected.length})
            </Button>
            <Button variant="ghost" onClick={reset}>
              {t("Cancel")}
            </Button>
          </div>
        </>
      )}
      {busy && <p role="status">{t("Saving selected connections…")}</p>}
      {!!outcomes.length && (
        <ul className="grid gap-1" aria-label={t("Connection import results")}>
          {outcomes.map((r, i) => (
            <li key={i} className="rounded-md border p-2 text-sm">
              <strong>{r.name}</strong> ·{" "}
              {r.status === "saved"
                ? t("Saved — discovery pending")
                : r.status === "exists"
                  ? t("Already saved — unchanged")
                  : r.status === "uncertain"
                    ? t("Not confirmed — check existing connections before retrying")
                    : t("Not attempted")}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
