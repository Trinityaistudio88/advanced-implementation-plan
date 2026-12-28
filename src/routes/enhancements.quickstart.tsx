import { createFileRoute, Link } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DemoTag, PageHeader, Pill, Section, Surface } from "@/design-system/ui";
import { QUICKSTART } from "@/domain/enhancements";
import { hasFeature } from "@/domain/entitlements";
import { formatMoney, ownsPack, productBySku } from "@/domain/pricing";
import { useI18n } from "@/i18n";
import { UpgradeHint } from "@/licensing/Gate";
import { services } from "@/services";
import { useApp } from "@/store/store";

export const Route = createFileRoute("/enhancements/quickstart")({
  head: () => ({
    meta: [
      { title: "QuickStart Automation Pack — TRINITY ONE" },
      {
        name: "description",
        content:
          "Twelve ready-to-customize routines with setup guidance. Optional, one-time, and never switched on without you.",
      },
      { property: "og:title", content: "QuickStart Automation Pack — TRINITY ONE" },
      {
        property: "og:description",
        content: "Twelve ready-to-customize routines with setup guidance.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: QuickStart,
});

const GUIDE = [
  "Choose a template and install it. It is saved switched off.",
  "Open it under Actions → Routines and adjust the schedule and steps.",
  "Connect what it reads from, then switch it on. Anything sensitive still asks for approval.",
];

function QuickStart() {
  const { t, tx, lang } = useI18n();
  const navigate = Route.useNavigate();
  const tier = useApp((s) => s.license.tier);
  const owned = useApp((s) => ownsPack(s.ownedPacks, "quickstart"));
  const canInstall = hasFeature(tier, QUICKSTART.requires);
  const price = productBySku("TRI-PACK-QUICKSTART")?.price;

  const install = (id: string) => {
    const result = services.enhancements.installTemplate(id);
    if (result.ok)
      toast.success(t("Installed as a routine"), {
        description: t("It is switched off until you turn it on."),
        action: {
          label: t("Open"),
          onClick: () => void navigate({ to: "/actions", search: { tab: "routines" } }),
        },
      });
  };

  return (
    <>
      <PageHeader
        eyebrow={t("Optional add-on")}
        title={t("QuickStart Automation Pack")}
        demo
        description={t(
          "Twelve ready-to-customize routines with setup guidance. Installing one never connects a service or acts for you: each routine starts switched off.",
        )}
      />

      <Surface className="mb-10 grid gap-4 p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {owned ? (
              <Pill tone="success">
                <Check className="size-3" aria-hidden />
                {t("You own this")}
              </Pill>
            ) : price ? (
              <span className="font-display text-3xl">{formatMoney(price, lang)}</span>
            ) : null}
            {!owned ? (
              <span className="text-xs text-muted-foreground">{t("one-time, provisional")}</span>
            ) : null}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {owned
              ? t("Every template below is yours to install. There is nothing more to buy.")
              : t(
                  "Works with PRO and OMNI. It adds templates and guidance only, and does not unlock other plan features.",
                )}
          </p>
        </div>
        {owned ? null : canInstall ? (
          <Button asChild>
            <Link
              to="/checkout"
              search={{ pack: "quickstart" }}
              onClick={() =>
                services.analytics.track("enhancement_selected", { pack: "quickstart" })
              }
            >
              {t("Add to demonstration order")}
            </Link>
          </Button>
        ) : null}
      </Surface>

      {!canInstall ? (
        <Section
          title={t("Needs the automation builder")}
          description={t(
            "Saving a template as a routine is part of PRO. You can read every template below first.",
          )}
        >
          <UpgradeHint feature={QUICKSTART.requires} />
        </Section>
      ) : null}

      <Section title={t("How to use it")}>
        <ol className="grid gap-2 sm:grid-cols-3">
          {GUIDE.map((step, i) => (
            <li key={step} className="surface p-4">
              <p className="eyebrow text-primary-text">{String(i + 1).padStart(2, "0")}</p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(step)}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section title={t("What is inside")} action={<DemoTag>{t("Preview")}</DemoTag>}>
        <ul className="grid gap-3 sm:grid-cols-2">
          {QUICKSTART.templates.map((tpl) => (
            <li key={tpl.id} className="surface flex flex-col p-5">
              <h3 className="text-base font-semibold">{t(tpl.category)}</h3>
              <p className="mt-2 flex-1 text-sm italic leading-relaxed text-muted-foreground">
                “{tx(tpl.prompt)}”
              </p>
              <p className="mt-3 text-xs text-muted-foreground">
                {tpl.needs.length
                  ? t("Reads from: {list}", { list: tpl.needs.map((n) => t(n)).join(", ") })
                  : t("Works without any connection")}
              </p>
              {owned && canInstall ? (
                <div className="mt-4">
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={t("Install {name} as a routine", { name: t(tpl.category) })}
                    onClick={() => install(tpl.id)}
                  >
                    {t("Install as a routine")}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
