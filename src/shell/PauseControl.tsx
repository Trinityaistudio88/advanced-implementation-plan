import { OctagonPause, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { useApp } from "@/store/store";

/** Emergency pause. Always reachable, one tap, no confirmation needed to stop. */
export function PauseControl({
  variant = "icon",
  className,
}: {
  variant?: "icon" | "full";
  className?: string;
}) {
  const { t } = useI18n();
  const paused = useApp((s) => s.paused);
  const toggle = () => {
    services.safety.setPaused(!paused);
    if (paused) toast(t("Assistant resumed"));
    else
      toast(t("Emergency pause is on"), {
        description: t("All autonomous activity is stopped until you resume."),
      });
  };
  const label = paused ? t("Resume assistant") : t("Emergency pause");
  if (variant === "full") {
    return (
      <Button
        variant={paused ? "default" : "outline"}
        className={cn("w-full justify-start", className)}
        onClick={toggle}
        aria-pressed={paused}
      >
        {paused ? <Play aria-hidden /> : <OctagonPause aria-hidden />}
        {label}
      </Button>
    );
  }
  return (
    <Button
      variant={paused ? "default" : "ghost"}
      size="icon"
      onClick={toggle}
      aria-pressed={paused}
      aria-label={label}
      title={label}
      className={className}
    >
      {paused ? <Play aria-hidden /> : <OctagonPause aria-hidden />}
    </Button>
  );
}

export function PauseBanner() {
  const { t } = useI18n();
  const paused = useApp((s) => s.paused);
  if (!paused) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-primary/30 bg-primary/10 px-5 py-2.5 text-sm"
    >
      <span>
        <strong className="font-semibold">{t("Emergency pause is on")}.</strong>{" "}
        {t("All autonomous activity is stopped until you resume.")}
      </span>
      <Button size="sm" onClick={() => services.safety.setPaused(false)}>
        {t("Resume assistant")}
      </Button>
    </div>
  );
}
