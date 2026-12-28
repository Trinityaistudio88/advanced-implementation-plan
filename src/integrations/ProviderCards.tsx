import { useState } from "react";
import { Cloud, Cpu, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Pill, StatusDot } from "@/design-system/ui";
import type { ConnectionState, ProviderAuth, ProviderConnection } from "@/domain/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { useApp } from "@/store/store";

export const CONNECTION_STATES: ConnectionState[] = [
  "not_connected",
  "connecting",
  "connected",
  "expired",
  "failed",
  "limit",
];
export const STATE_LABEL: Record<ConnectionState, string> = {
  not_connected: "Not connected",
  connecting: "Connecting",
  connected: "Connected",
  expired: "Connection expired",
  failed: "Verification failed",
  limit: "Usage limit reached",
};
const STATE_LEVEL: Record<ConnectionState, "off" | "live" | "ok" | "attention" | "error"> = {
  not_connected: "off",
  connecting: "live",
  connected: "ok",
  expired: "attention",
  failed: "error",
  limit: "attention",
};
const STATE_HELP: Record<ConnectionState, string> = {
  not_connected: "",
  connecting: "Checking the connection…",
  connected: "Demonstration connection. No live model is being called.",
  expired: "The authorization has expired. Reconnect to continue.",
  failed: "The connection could not be verified. Nothing was stored.",
  limit: "The usage limit you set has been reached. Raise it or wait for the next period.",
};
const AUTH: Record<ProviderAuth, { label: string; icon: typeof KeyRound }> = {
  api_credential: { label: "Requires an API credential", icon: KeyRound },
  official_authorization: { label: "Official account authorization", icon: ShieldCheck },
  managed_usage: { label: "Managed usage", icon: Cloud },
  local: { label: "Runs locally", icon: Cpu },
};

function ProviderCard({
  provider,
  showStateTester,
}: {
  provider: ProviderConnection;
  showStateTester: boolean;
}) {
  const { t, tx } = useI18n();
  const [busy, setBusy] = useState(false);
  const auth = AUTH[provider.auth];
  const plannedOnly = provider.availability === "planned";
  const needsReconnect = provider.state === "expired" || provider.state === "failed";

  const connect = async () => {
    setBusy(true);
    const result = await services.providers.connect(provider.id);
    setBusy(false);
    if (result.ok)
      toast.success(t("{name} shown as connected", { name: provider.name }), {
        description: t("Demonstration only: no credential was requested or stored."),
      });
  };

  return (
    <article className="surface flex flex-col p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <h3 className="truncate text-base font-semibold">{provider.name}</h3>
        {plannedOnly ? (
          <Pill>{t("Planned")}</Pill>
        ) : (
          <Pill
            tone={
              provider.state === "connected"
                ? "success"
                : provider.state === "failed"
                  ? "danger"
                  : provider.state === "not_connected"
                    ? "neutral"
                    : "warning"
            }
          >
            {provider.state === "connecting" ? (
              <Loader2 className="size-3 animate-spin" aria-hidden />
            ) : (
              <StatusDot level={STATE_LEVEL[provider.state]} />
            )}
            {t(STATE_LABEL[provider.state])}
          </Pill>
        )}
      </div>
      <p className="mt-3 flex items-center gap-2 text-xs font-medium text-foreground/80">
        <auth.icon className="size-3.5 text-primary-text" aria-hidden />
        {t(auth.label)}
      </p>
      <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
        {tx(provider.explanation)}
      </p>
      {!plannedOnly && STATE_HELP[provider.state] ? (
        <p className="mt-3 text-xs text-muted-foreground">{t(STATE_HELP[provider.state])}</p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {plannedOnly ? (
          <Button variant="secondary" size="sm" disabled>
            {t("Not available yet")}
          </Button>
        ) : provider.state === "connected" || provider.state === "limit" ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => services.providers.disconnect(provider.id)}
          >
            {t("Disconnect")}
          </Button>
        ) : (
          <Button
            size="sm"
            variant={needsReconnect ? "default" : "secondary"}
            onClick={connect}
            disabled={busy || provider.state === "connecting"}
          >
            {needsReconnect ? t("Reconnect") : t("Connect (demonstration)")}
          </Button>
        )}
      </div>
      {showStateTester && !plannedOnly ? (
        <div className="mt-4 border-t border-hairline pt-3">
          <p className="eyebrow mb-2">{t("Preview a state")}</p>
          <div className="flex flex-wrap gap-1">
            {CONNECTION_STATES.map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={provider.state === st}
                onClick={() => services.providers.setDemoState(provider.id, st)}
                className={cn(
                  "min-h-8 cursor-pointer rounded-full px-2.5 text-xs transition-colors",
                  provider.state === st
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(STATE_LABEL[st])}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function ProviderCards({ showStateTester = true }: { showStateTester?: boolean }) {
  const { t } = useI18n();
  const providers = useApp((s) => s.providers);
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        {providers.map((p) => (
          <ProviderCard key={p.id} provider={p} showStateTester={showStateTester} />
        ))}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        {t(
          "A consumer subscription such as ChatGPT Plus, Claude Pro or Gemini does not include API access for third-party apps. This demonstration never asks for, or stores, a real credential.",
        )}
      </p>
    </div>
  );
}
