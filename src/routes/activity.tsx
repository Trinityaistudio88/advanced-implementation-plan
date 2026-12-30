import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, Pill, StateView } from "@/design-system/ui";
import { activeScope, inScope } from "@/domain/context";
import { formatRelative, useI18n } from "@/i18n";
import { LiveActivity } from "@/notifications/LiveActivity";
import { useApp, useLive } from "@/store/store";

export const Route = createFileRoute("/activity")({
  head: () => ({
    meta: [
      { title: "Activity — TRINITY ONE" },
      {
        name: "description",
        content: "A plain record of what you and your assistant did in the current context.",
      },
      { property: "og:title", content: "Activity — TRINITY ONE" },
      {
        property: "og:description",
        content: "A plain record of what you and your assistant did in the current context.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Activity,
});

function Activity() {
  const live = useLive();
  return live ? <LiveActivity /> : <DemoActivity />;
}

function DemoActivity() {
  const { t, tx, lang } = useI18n();
  const scope = useApp((s) => activeScope(s.context));
  const activity = inScope(
    useApp((s) => s.activity),
    scope,
  );
  return (
    <>
      <PageHeader
        eyebrow={t("Activity")}
        title={t("Action history")}
        demo
        description={t(
          "What you and your assistant did in the current context. Entries marked as sample runs were not really carried out.",
        )}
      />
      {activity.length === 0 ? (
        <StateView kind="empty" title={t("No activity recorded.")} />
      ) : (
        <ul className="grid">
          {activity.map((a) => (
            <li
              key={a.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 border-b border-hairline py-4 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="text-sm leading-relaxed">{tx(a.text)}</p>
                <p className="mt-1.5">
                  <Pill>{a.actor === "customer" ? t("You") : t("Assistant")}</Pill>
                </p>
              </div>
              <span className="text-xs text-muted-foreground">{formatRelative(a.at, lang)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
