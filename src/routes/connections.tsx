import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader, Pill, Section, StatusDot, TabStrip } from "@/design-system/ui";
import { tierIncludes } from "@/domain/entitlements";
import type { IntegrationCategory, IntegrationConnection } from "@/domain/types";
import { formatDate, useI18n } from "@/i18n";
import { ProviderCards } from "@/integrations/ProviderCards";
import { ProviderConfig } from "@/integrations/ProviderConfig";
import { TIER_NAME } from "@/licensing/Gate";
import { services } from "@/services";
import { openUpgrade } from "@/shell/ui-store";
import { useApp, useLive } from "@/store/store";

const TABS: IntegrationCategory[] = ["ai", "productivity", "communication", "business", "device"];
const TAB_LABEL: Record<IntegrationCategory, string> = {
  ai: "AI intelligence",
  productivity: "Productivity",
  communication: "Communication",
  business: "Business",
  device: "Device and home",
};
import artwork from "@/assets/art/connections.webp.asset.json";

export const Route = createFileRoute("/connections")({
  validateSearch: (search: Record<string, unknown>): { tab?: IntegrationCategory } => {
    const tab = search["tab"];
    return TABS.includes(tab as IntegrationCategory) && tab !== "ai"
      ? { tab: tab as IntegrationCategory }
      : {};
  },
  head: () => ({
    meta: [
      { title: "Connections — TRINITY ONE" },
      {
        name: "description",
        content:
          "Connect AI providers and the apps you use. Every connection explains its permissions and can be disconnected at any time.",
      },
      { property: "og:title", content: "Connections — TRINITY ONE" },
      {
        property: "og:description",
        content: "AI providers and app integrations, each with clear permissions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Connections,
});

function IntegrationCard({ integration }: { integration: IntegrationConnection }) {
  const { t, tx, lang } = useI18n();
  const tier = useApp((s) => s.license.tier);
  const [busy, setBusy] = useState(false);
  const unlocked = tierIncludes(tier, integration.minTier);
  const state = integration.state;

  const connect = async () => {
    setBusy(true);
    const result = await services.integrations.connect(integration.id);
    setBusy(false);
    if (result.ok)
      toast.success(t("{name} shown as connected", { name: integration.name }), {
        description: t("Demonstration only: no account was authorized and nothing was read."),
      });
  };

  return (
    <article className="surface flex flex-col p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <h3 className="truncate text-base font-semibold">{integration.name}</h3>
        {state === "planned" ? (
          <Pill>{t("Planned")}</Pill>
        ) : (
          <Pill
            tone={state === "connected" ? "success" : state === "expired" ? "warning" : "neutral"}
          >
            <StatusDot
              level={state === "connected" ? "ok" : state === "expired" ? "attention" : "off"}
            />
            {t(
              {
                connected: "Connected",
                disconnected: "Not connected",
                expired: "Connection expired",
              }[state],
            )}
          </Pill>
        )}
      </div>
      <dl className="mt-4 grid flex-1 content-start gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">{t("What it may do")}</dt>
          <dd className="mt-0.5 leading-relaxed">{tx(integration.permissions)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("Authorization")}</dt>
          <dd className="mt-0.5">{tx(integration.auth)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("Capabilities")}</dt>
          <dd className="mt-1.5">
            <ul className="grid gap-1">
              {integration.capabilities.map((c) => (
                <li key={tx(c)} className="flex items-center gap-2">
                  <Check className="size-3.5 text-primary-text" aria-hidden />
                  {tx(c)}
                </li>
              ))}
            </ul>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("Last successful synchronization")}</dt>
          <dd className="mt-0.5">
            {integration.lastSync
              ? formatDate(integration.lastSync, lang, { dateStyle: "medium", timeStyle: "short" })
              : t("None yet — nothing has been synchronized")}
          </dd>
        </div>
      </dl>
      <div className="mt-5 flex flex-wrap gap-2">
        {!unlocked ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              openUpgrade(
                integration.minTier === "omni" ? "orchestration.advanced" : "integrations.expanded",
              )
            }
          >
            {t("Included in {tier}", { tier: TIER_NAME[integration.minTier] })}
          </Button>
        ) : state === "planned" ? (
          <Button size="sm" variant="secondary" disabled>
            {t("Not available yet")}
          </Button>
        ) : state === "connected" ? (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => services.integrations.disconnect(integration.id)}
            >
              {t("Disconnect")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => services.integrations.simulateExpiry(integration.id)}
            >
              {t("Preview expired state")}
            </Button>
          </>
        ) : state === "expired" ? (
          <>
            <Button size="sm" onClick={connect} disabled={busy}>
              {busy ? t("Connecting…") : t("Reconnect")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => services.integrations.disconnect(integration.id)}
            >
              {t("Disconnect")}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" onClick={connect} disabled={busy}>
            {busy ? t("Connecting…") : t("Connect (demonstration)")}
          </Button>
        )}
      </div>
    </article>
  );
}

function Connections() {
  const live = useLive();
  const { t } = useI18n();
  const { tab = "ai" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const integrations = useApp((s) => s.integrations);
  const list = integrations.filter((i) => i.category === tab);

  if (live)
    return (
      <>
        <PageHeader
          art={artwork.url}
          eyebrow={t("Connections")}
          title={t("Apps and providers")}
          description={t("Manage your authorized actions and connected intelligence.")}
        />
        <div className="surface grid gap-3 p-5 sm:grid-cols-2">
          <Button asChild>
            <Link to="/actions" search={{ view: "apps" }}>
              {t("Connect your AI provider")}
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/actions" search={{ view: "tasks" }}>
              {t("Tasks and approvals")}
            </Link>
          </Button>
        </div>
      </>
    );

  return (
    <>
      <PageHeader
        art={artwork.url}
        eyebrow={t("Connections")}
        title={t("What your assistant can reach")}
        demo
        description={t(
          "Connections are simulated in this release: no account is authorized, no credential is requested and nothing is read from any service.",
        )}
      />
      <TabStrip
        label={t("Connection categories")}
        value={tab}
        onChange={(id) => void navigate({ to: ".", search: id === "ai" ? {} : { tab: id } })}
        tabs={TABS.map((id) => ({ id, label: t(TAB_LABEL[id]) }))}
      />
      {tab === "ai" ? (
        <>
          <Section
            title={t("AI providers")}
            description={t("Each card says what connecting it requires.")}
          >
            <ProviderCards />
          </Section>
          <Section title={t("Provider configuration")}>
            <ProviderConfig />
          </Section>
        </>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.map((i) => (
            <IntegrationCard key={i.id} integration={i} />
          ))}
        </div>
      )}
    </>
  );
}
