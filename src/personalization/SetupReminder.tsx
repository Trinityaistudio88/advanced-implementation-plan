import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { setupProgress } from "@/domain/setup";
import { useI18n } from "@/i18n";
import { useSetup } from "./useSetup";

export function SetupReminder() {
  const { t } = useI18n();
  const progress = setupProgress(useSetup());
  if (progress.done >= progress.total) return null;
  return (
    <Link
      to="/setup"
      className="surface surface-lit mt-8 flex items-center justify-between gap-3 p-5"
    >
      <span>
        <span className="block text-sm font-semibold">{t("Finish setting up")}</span>
        <span className="block text-sm text-muted-foreground">
          {t("{done} of {total} done", progress)}
        </span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-primary-text" aria-hidden />
    </Link>
  );
}
