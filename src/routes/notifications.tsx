import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageHeader, Section, StateView, Surface } from "@/design-system/ui";
import { formatRelative, useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { NotificationPreferences } from "@/notifications/NotificationPreferences";
import { services } from "@/services";
import { LiveInbox } from "@/notifications/LiveInbox";
import { useApp, useLive } from "@/store/store";

export const Route = createFileRoute("/notifications")({
  head: () => ({
    meta: [
      { title: "Notifications — TRINITY ONE" },
      {
        name: "description",
        content:
          "Suggestions, approval requests and health alerts, with your notification preferences and quiet hours.",
      },
      { property: "og:title", content: "Notifications — TRINITY ONE" },
      {
        property: "og:description",
        content:
          "Suggestions, approval requests and health alerts, with your notification preferences and quiet hours.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Notifications,
});

function Notifications() {
  const live = useLive();
  return live ? <LiveInbox /> : <DemoNotifications />;
}

function DemoNotifications() {
  const { t, tx, lang } = useI18n();
  const notifications = useApp((s) => s.notifications);
  const unread = notifications.some((n) => !n.read);
  return (
    <>
      <PageHeader
        eyebrow={t("Notifications")}
        title={t("What needs you")}
        demo
        actions={
          unread ? (
            <Button variant="secondary" onClick={() => services.notifications.markAllRead()}>
              {t("Mark all as read")}
            </Button>
          ) : undefined
        }
      />
      <Section>
        {notifications.length === 0 ? (
          <StateView kind="empty" title={t("No notifications")} />
        ) : (
          <ul className="grid gap-2">
            {notifications.map((n) => (
              <li key={n.id}>
                <Link
                  to={n.to}
                  onClick={() => services.notifications.markRead(n.id)}
                  className={cn(
                    "surface grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 p-5 transition-colors hover:border-primary/50",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1.5 size-2 rounded-full",
                      n.read ? "bg-transparent" : "bg-primary",
                    )}
                  />
                  <span className="min-w-0">
                    <span className={cn("block text-sm", n.read ? "font-normal" : "font-semibold")}>
                      {!n.read ? <span className="sr-only">{t("Unread")}: </span> : null}
                      {tx(n.title)}
                    </span>
                    <span className="mt-1 block text-sm text-muted-foreground">{tx(n.body)}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatRelative(n.createdAt, lang)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={t("Notifications and quiet hours")}>
        <Surface>
          <NotificationPreferences />
        </Surface>
      </Section>
    </>
  );
}
