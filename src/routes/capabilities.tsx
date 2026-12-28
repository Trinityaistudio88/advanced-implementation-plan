import { createFileRoute, Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Pill, StatusDot } from "@/design-system/ui";
import { tierIncludes } from "@/domain/entitlements";
import { useI18n } from "@/i18n";
import { TierBadge, TIER_NAME } from "@/licensing/Gate";
import { openUpgrade } from "@/shell/ui-store";
import { CAPABILITIES } from "@/store/seed";
import { useApp } from "@/store/store";

export const Route = createFileRoute("/capabilities")({
  head: () => ({
    meta: [
      { title: "Capabilities — TRINITY ONE" },
      {
        name: "description",
        content:
          "One assistant, many skills. See the specialist capabilities your assistant activates when you need them.",
      },
      { property: "og:title", content: "Capabilities — TRINITY ONE" },
      {
        property: "og:description",
        content: "The specialist capabilities your assistant activates when needed.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Capabilities,
});

function Capabilities() {
  const { t, tx } = useI18n();
  const tier = useApp((s) => s.license.tier);
  const name = useApp((s) => s.assistant.name);
  const paused = useApp((s) => s.paused);
  return (
    <>
      <PageHeader
        eyebrow={t("Specialist intelligence")}
        title={t("One assistant, many skills")}
        description={t(
          "You only ever talk to {name}. These capabilities are activated behind the scenes when a request needs them, all inside one governed runtime with the same permissions and safeguards.",
          { name },
        )}
      />
      <ul className="grid gap-3 sm:grid-cols-2">
        {CAPABILITIES.map((c) => {
          const unlocked = tierIncludes(tier, c.minTier);
          const ready = unlocked && c.availability === "available" && !paused;
          return (
            <li key={c.id} className="surface flex flex-col p-5">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <h2 className="text-base font-semibold leading-snug">{tx(c.name)}</h2>
                <TierBadge tier={c.minTier} />
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {tx(c.description)}
              </p>
              <dl className="mt-4 grid gap-2.5 text-sm">
                <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3">
                  <dt className="text-xs text-muted-foreground">{t("Availability")}</dt>
                  <dd className="flex items-center gap-2">
                    <StatusDot level={ready ? "ok" : "off"} />
                    {!unlocked
                      ? t("Included in {tier}", { tier: TIER_NAME[c.minTier] })
                      : c.availability === "planned"
                        ? t("Planned")
                        : paused
                          ? t("Paused")
                          : t("Available")}
                  </dd>
                </div>
                <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3">
                  <dt className="text-xs text-muted-foreground">{t("Current activity")}</dt>
                  <dd>{ready ? t("Standing by") : "—"}</dd>
                </div>
                <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3">
                  <dt className="text-xs text-muted-foreground">{t("Permissions")}</dt>
                  <dd>{c.permissions.map((p) => tx(p)).join(", ")}</dd>
                </div>
                <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3">
                  <dt className="text-xs text-muted-foreground">{t("Skills")}</dt>
                  <dd className="flex flex-wrap gap-1.5">
                    {c.skills.map((s) => (
                      <Pill key={tx(s)}>{tx(s)}</Pill>
                    ))}
                  </dd>
                </div>
                <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3">
                  <dt className="text-xs text-muted-foreground">{t("Task history")}</dt>
                  <dd>
                    <Link
                      to="/activity"
                      className="inline-flex min-h-6 items-center text-primary-text underline-offset-4 hover:underline"
                    >
                      {t("View activity")}
                    </Link>
                  </dd>
                </div>
              </dl>
              {!unlocked ? (
                <div className="mt-4">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      openUpgrade(
                        c.minTier === "omni" ? "specialists.advanced" : "learning.advanced",
                      )
                    }
                  >
                    <Lock aria-hidden />
                    {t("See what {tier} adds", { tier: TIER_NAME[c.minTier] })}
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
