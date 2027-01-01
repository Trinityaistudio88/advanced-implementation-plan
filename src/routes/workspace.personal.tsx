import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageHeader, StateView } from "@/design-system/ui";
import { PERSONAL_SCOPE } from "@/domain/types";
import { useI18n } from "@/i18n";
import { services } from "@/services";
import { LiveOperationsBoard } from "@/workspaces/LiveOperationsBoard";
import { useApp, useLive } from "@/store/store";
import { PERSONAL_CATEGORIES } from "@/workspaces/categories";
import { ItemBoard } from "@/workspaces/ItemBoard";
import artwork from "@/assets/art/personal.webp.asset.json";

export const Route = createFileRoute("/workspace/personal")({
  head: () => ({
    meta: [
      { title: "Personal life — TRINITY ONE" },
      {
        name: "description",
        content:
          "Goals, habits, appointments, tasks, projects, people, trips and notes — every category optional, all in one simple place.",
      },
      { property: "og:title", content: "Personal life — TRINITY ONE" },
      { property: "og:description", content: "Your personal organization workspace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PersonalWorkspace,
});

function PersonalWorkspace() {
  const { t } = useI18n();
  const live = useLive();
  const mode = useApp((s) => s.context.mode);
  return (
    <>
      <PageHeader
        art={artwork.url}
        eyebrow={t("Workspace")}
        title={t("Personal life")}
        description={t(
          "Keep only what is useful to you. Everything here stays in your personal context and is never shown inside a business.",
        )}
      />
      {mode === "business" ? (
        <StateView
          kind="denied"
          title={t("You are in a business context")}
          description={t(
            "Personal information is kept out of view while you work in a business. Switch to Personal to see it.",
          )}
          action={
            <Button
              onClick={() => services.workspace.setContext({ mode: "personal", businessId: null })}
            >
              {t("Switch to Personal")}
            </Button>
          }
        />
      ) : live ? (
        <LiveOperationsBoard scope="personal" />
      ) : (
        <ItemBoard scope={PERSONAL_SCOPE} kind="personal" categories={PERSONAL_CATEGORIES} />
      )}
    </>
  );
}
