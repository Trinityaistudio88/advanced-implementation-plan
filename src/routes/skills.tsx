import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/design-system/ui";
import { useI18n } from "@/i18n";
import { LiveSkillsPage } from "@/integrations/LiveSkillsPage";
import { AboutMe } from "@/integrations/AboutMe";
import { SkillLibrary } from "@/integrations/SkillLibrary";

export const Route = createFileRoute("/skills")({
  head: () => ({
    meta: [
      { title: "Skills — TRINITY ONE" },
      { name: "description", content: "Your reusable skills and skill packages." },
    ],
  }),
  component: Skills,
});

function Skills() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader
        eyebrow={t("Skills")}
        title={t("Your skills")}
        description={t("Reusable steps your assistant has learned, with their versions and tests.")}
      />
      <AboutMe />
      <SkillLibrary />
      <LiveSkillsPage />
    </>
  );
}
