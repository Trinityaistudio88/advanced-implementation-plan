import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageHeader, Section } from "@/design-system/ui";
import { useI18n } from "@/i18n";
import { setDemoPanel } from "@/shell/ui-store";

export const Route = createFileRoute("/help")({
  head: () => ({
    meta: [
      { title: "Help — TRINITY ONE" },
      {
        name: "description",
        content:
          "What is real and what is simulated in this TRINITY ONE release, and how to start over.",
      },
      { property: "og:title", content: "Help — TRINITY ONE" },
      {
        property: "og:description",
        content:
          "What is real and what is simulated in this TRINITY ONE release, and how to start over.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Help,
});

const FAQ: [string, string][] = [
  [
    "What is simulated?",
    "Assistant replies, provider and app connections, automation runs, recoveries and license changes. Nothing is sent, bought or read outside this app.",
  ],
  [
    "Where is my data kept?",
    "Only in this browser. Clearing the browser's site data, or resetting the demonstration, removes it.",
  ],
  [
    "How do I change tier?",
    "Open Plan & license, or the demonstration controls. No payment is taken and nothing you created is lost.",
  ],
  [
    "How do I stop everything?",
    "Use the emergency pause. It is always in the top bar on phones and in the sidebar on larger screens.",
  ],
];

function Help() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader eyebrow={t("Help")} title={t("Good to know")} />
      <Section>
        <dl className="grid gap-6">
          {FAQ.map(([q, a]) => (
            <div key={q}>
              <dt className="text-base font-semibold">{t(q)}</dt>
              <dd className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                {t(a)}
              </dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section
        title={t("Support")}
        description={t("Support is not staffed in this demonstration release.")}
      >
        <Button variant="secondary" onClick={() => setDemoPanel(true)}>
          {t("Open demonstration controls")}
        </Button>
      </Section>
    </>
  );
}
