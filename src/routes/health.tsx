import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { DemoTag, PageHeader, Pill, Section, StatusDot } from "@/design-system/ui";
import { formatRelative, useI18n } from "@/i18n";
import { services } from "@/services";
import { useApp } from "@/store/store";

export const Route = createFileRoute("/health")({
  head: () => ({
    meta: [
      { title: "System health — TRINITY ONE" },
      { name: "description", content: "Assistant availability, connections, workflows and memory, explained in plain language." },
      { property: "og:title", content: "System health — TRINITY ONE" },
      { property: "og:description", content: "Assistant availability, connections, workflows and memory, explained in plain language." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Health,
});

const RECOVERY = ["Transient-error retry", "Exponential backoff", "Authorized provider fallback", "Failed workflow recovery", "Checkpoint-based task resumption", "Duplicate prevention", "Expired authorization handling", "Invalid output detection", "Safe workflow suspension", "Verified rollback where supported"];

function Health() {
  const { t, tx, lang } = useI18n();
  // Re-read the snapshot whenever anything in the demo state changes.
  useApp((s) => s);
  const rows = services.health.snapshot();
  const events = useApp((s) => s.recoveryEvents);
  const expired = useApp((s) => s.integrations).filter((i) => i.state === "expired");
  return (
    <>
      <PageHeader eyebrow={t("System health")} title={t("How everything is running")} demo />
      <Section>
        <ul className="grid gap-2">
          {rows.map((r) => {
            const body = (
              <>
                <StatusDot level={r.level} className="mt-1.5" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{tx(r.label)}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{tx(r.detail)}</span>
                </span>
                {r.to ? <ArrowRight className="mt-1 size-4 text-primary-text" aria-hidden /> : <span />}
              </>
            );
            const cls = "surface grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 p-5";
            return <li key={r.id}>{r.to ? <Link to={r.to} className={`${cls} transition-colors hover:border-primary/50`}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
          })}
        </ul>
      </Section>
      <Section title={t("Pending reconnections")}>
        {expired.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No connection needs to be renewed.")}</p>
        ) : (
          <ul className="grid gap-2">
            {expired.map((i) => (
              <li key={i.id}>
                <Link to="/connections" className="surface block p-4 text-sm">
                  {t("{name} needs to be renewed. Your other assistant capabilities remain available.", { name: i.name })}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={t("Recent recovery activity")} description={t("Simulated examples. No real recovery has taken place.")} action={<DemoTag>{t("Simulated")}</DemoTag>}>
        <ul className="grid gap-2">
          {events.map((e) => (
            <li key={e.id} className="surface p-5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold">{tx(e.title)}</p>
                <Pill tone={e.status === "resolved" ? "success" : e.status === "needs_customer" ? "warning" : "neutral"}>{t({ resolved: "Resolved", needs_customer: "Needs you", monitoring: "Monitoring" }[e.status])}</Pill>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{tx(e.explanation)}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                {tx(e.strategy)} · {formatRelative(e.at, lang)}
              </p>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t("Recovery capabilities")} description={t("Prepared in the interface. They become active with the execution backend.")}>
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {RECOVERY.map((r) => (
            <li key={r} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline py-3 text-sm">
              {t(r)}
              <Pill>{t("Prepared")}</Pill>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
