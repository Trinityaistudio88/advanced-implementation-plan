import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  ChoiceChip,
  DemoTag,
  PageHeader,
  Pill,
  Section,
  SettingRow,
  StatusDot,
  Surface,
} from "@/design-system/ui";
import { formatRelative, useI18n } from "@/i18n";
import { services } from "@/services";
import { LiveSupport } from "@/integrations/LiveSupport";
import { LiveBudget } from "@/integrations/LiveBudget";
import { useApp, useLive } from "@/store/store";

export const Route = createFileRoute("/health")({
  head: () => ({
    meta: [
      { title: "System health — TRINITY ONE" },
      {
        name: "description",
        content:
          "Assistant availability, connections, workflows and memory, explained in plain language.",
      },
      { property: "og:title", content: "System health — TRINITY ONE" },
      {
        property: "og:description",
        content:
          "Assistant availability, connections, workflows and memory, explained in plain language.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Health,
});

const RECOVERY = [
  "Transient-error retry",
  "Exponential backoff",
  "Authorized provider fallback",
  "Failed workflow recovery",
  "Checkpoint-based task resumption",
  "Duplicate prevention",
  "Expired authorization handling",
  "Invalid output detection",
  "Safe workflow suspension",
  "Verified rollback where supported",
];

function Health() {
  const live = useLive();
  return live ? <LiveHealth /> : <DemoHealth />;
}

function LiveHealth() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader
        eyebrow={t("System health")}
        title={t("How everything is running")}
        description={t(
          "Real server diagnostics and enforceable AI usage limits. Changes apply to the signed-in account.",
        )}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={t("System diagnostics")}>
          <LiveSupport />
        </Section>
        <Section title={t("Usage limits")}>
          <LiveBudget />
        </Section>
      </div>
      <Section title={t("More controls")}>
        <Surface className="grid gap-3">
          <Link to="/connections" className="text-sm text-primary-text">
            {t("Manage connections")}
          </Link>
          <Link to="/activity" className="text-sm text-primary-text">
            {t("Activity history")}
          </Link>
          <Link to="/privacy" className="text-sm text-primary-text">
            {t("Privacy & autonomy")}
          </Link>
        </Surface>
      </Section>
    </>
  );
}

function DemoHealth() {
  const { t, tx, lang } = useI18n();
  // Re-read the snapshot whenever anything in the demo state changes.
  useApp((s) => s);
  const rows = services.health.snapshot();
  const events = useApp((s) => s.recoveryEvents);
  const expired = useApp((s) => s.integrations).filter((i) => i.state === "expired");
  const recovery = useApp((s) => s.recovery);
  const config = useApp((s) => s.providerConfig);
  const providers = useApp((s) => s.providers).filter(
    (p) => p.availability === "available" && p.id !== config.primary,
  );
  const actions = useApp((s) => s.actions);
  const LEVEL = { ok: "Working", attention: "Needs attention", off: "Not active" } as const;
  return (
    <>
      <PageHeader eyebrow={t("System health")} title={t("How everything is running")} demo />
      <Section>
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((r) => {
            const body = (
              <>
                <StatusDot level={r.level} className="mt-1.5" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">
                    {tx(r.label)}{" "}
                    <span className="font-normal text-muted-foreground">· {t(LEVEL[r.level])}</span>
                  </span>
                  <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                    {tx(r.detail)}
                  </span>
                </span>
                {r.to ? (
                  <ArrowRight className="mt-1 size-4 text-primary-text" aria-hidden />
                ) : (
                  <span />
                )}
              </>
            );
            const cls = "surface grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 p-5";
            return (
              <li key={r.id} className="grid">
                {r.to ? (
                  <Link to={r.to} className={`${cls} transition-colors hover:border-primary/50`}>
                    {body}
                  </Link>
                ) : (
                  <div className={cls}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      </Section>
      <Section
        title={t("If something fails")}
        description={t(
          "You decide what Trinity may do on its own. In this release the settings are stored and applied to demonstration actions only.",
        )}
      >
        <Surface>
          <SettingRow
            htmlFor="rc-fallback"
            title={t("Allow a backup provider")}
            description={t(
              "The configured model is temporarily unavailable. Trinity can use an approved backup model if enabled.",
            )}
            control={
              <Switch
                id="rc-fallback"
                checked={recovery.fallbackAllowed}
                onCheckedChange={(v) => services.recovery.configure({ fallbackAllowed: v })}
              />
            }
          />
          {recovery.fallbackAllowed ? (
            <div className="border-b border-hairline py-4">
              <p className="mb-3 text-sm font-medium">{t("Approved backup provider")}</p>
              <div className="flex flex-wrap gap-2">
                <ChoiceChip
                  selected={config.fallback === null}
                  onClick={() => services.providers.configure({ fallback: null })}
                >
                  {t("None chosen")}
                </ChoiceChip>
                {providers.map((p) => (
                  <ChoiceChip
                    key={p.id}
                    selected={config.fallback === p.id}
                    onClick={() => services.providers.configure({ fallback: p.id })}
                  >
                    {p.name}
                  </ChoiceChip>
                ))}
              </div>
            </div>
          ) : null}
          <SettingRow
            htmlFor="rc-usage"
            title={t("Monthly usage limit")}
            description={t("Requests per month before Trinity stops and asks.")}
            control={
              <Input
                id="rc-usage"
                type="number"
                min={0}
                step={50}
                className="h-11 w-28"
                value={config.usageLimit}
                onChange={(e) =>
                  services.providers.configure({
                    usageLimit: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
            }
          />
          <SettingRow
            htmlFor="rc-spend"
            title={t("Monthly spending limit (USD)")}
            description={t("Applies to usage billed by your AI provider.")}
            control={
              <Input
                id="rc-spend"
                type="number"
                min={0}
                step={5}
                className="h-11 w-28"
                value={config.spendingLimit}
                onChange={(e) =>
                  services.providers.configure({
                    spendingLimit: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
            }
          />
          <SettingRow
            htmlFor="rc-retry"
            title={t("Retry failed work")}
            description={t("Off means a failed action stops and waits for you.")}
            control={
              <Switch
                id="rc-retry"
                checked={recovery.retryFailed}
                onCheckedChange={(v) => services.recovery.configure({ retryFailed: v })}
              />
            }
          />
          {recovery.retryFailed ? (
            <div className="border-b border-hairline py-4">
              <p className="mb-3 text-sm font-medium">{t("Most retries per action")}</p>
              <div className="flex flex-wrap gap-2">
                {[1, 3, 5].map((n) => (
                  <ChoiceChip
                    key={n}
                    selected={recovery.maxRetries === n}
                    onClick={() => services.recovery.configure({ maxRetries: n })}
                  >
                    {String(n)}
                  </ChoiceChip>
                ))}
              </div>
            </div>
          ) : null}
          <SettingRow
            htmlFor="rc-notify"
            title={t("Tell me when something fails")}
            control={
              <Switch
                id="rc-notify"
                checked={recovery.notifyFailures}
                onCheckedChange={(v) => services.recovery.configure({ notifyFailures: v })}
              />
            }
          />
        </Surface>
      </Section>
      <Section title={t("Pending reconnections")}>
        {expired.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No connection needs to be renewed.")}</p>
        ) : (
          <ul className="grid gap-2">
            {expired.map((i) => (
              <li key={i.id}>
                <Link to="/connections" className="surface block p-4 text-sm">
                  {t(
                    "{name} needs to be renewed. Your other assistant capabilities remain available.",
                    { name: i.name },
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section
        title={t("Recent recovery activity")}
        description={t("Simulated examples. No real recovery has taken place.")}
        action={<DemoTag>{t("Simulated")}</DemoTag>}
      >
        <ul className="grid gap-2">
          {events.map((e) => (
            <li key={e.id} className="surface p-5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold">{tx(e.title)}</p>
                <Pill
                  tone={
                    e.status === "resolved"
                      ? "success"
                      : e.status === "needs_customer"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {t(
                    { resolved: "Resolved", needs_customer: "Needs you", monitoring: "Monitoring" }[
                      e.status
                    ],
                  )}
                </Pill>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {tx(e.explanation)}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {tx(e.strategy)} · {t("Retries: {n}", { n: e.retries })}
                {e.actionId && actions.some((a) => a.id === e.actionId) ? (
                  <>
                    {" "}
                    ·{" "}
                    <Link to="/actions" search={{ tab: "timeline" }} className="text-primary-text">
                      {t("Related action")}
                    </Link>
                  </>
                ) : null}{" "}
                · {formatRelative(e.at, lang)}
              </p>
            </li>
          ))}
        </ul>
      </Section>
      <Section
        title={t("Recovery capabilities")}
        description={t("Prepared in the interface. They become active with the execution backend.")}
      >
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {RECOVERY.map((r) => (
            <li
              key={r}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline py-3 text-sm"
            >
              {t(r)}
              <Pill>{t("Prepared")}</Pill>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
