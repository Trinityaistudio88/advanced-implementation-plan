import { useState } from "react";
import { OctagonPause, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { requestLivePause, services } from "@/services";
import { useApp, useLive } from "@/store/store";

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
  const live = useLive();
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (live) await requestLivePause(!paused);
      else services.safety.setPaused(!paused);
      if (paused) toast(t("Assistant resumed"));
      else
        toast(t("Emergency pause is on"), {
          description: live
            ? t(
                "New autonomous work is blocked. Already dispatched external actions may still finish.",
              )
            : t("All autonomous activity is stopped until you resume."),
        });
    } catch {
      toast.error(
        t("The pause change could not be confirmed. Refresh to check the server status."),
      );
    } finally {
      setBusy(false);
    }
  };
  const label = paused ? t("Resume assistant") : t("Emergency pause");
  if (variant === "full") {
    return (
      <Button
        variant={paused ? "default" : "outline"}
        className={cn("w-full justify-start", className)}
        disabled={busy}
        onClick={() => void toggle()}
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
      disabled={busy}
      onClick={() => void toggle()}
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
  const live = useLive();
  if (!paused) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-primary/30 bg-primary/10 px-5 py-2.5 text-sm"
    >
      <span>
        <strong className="font-semibold">{t("Emergency pause is on")}.</strong>{" "}
        {live
          ? t(
              "New autonomous work is blocked. Already dispatched external actions may still finish.",
            )
          : t("All autonomous activity is stopped until you resume.")}
      </span>
      <PauseControl variant="full" className="w-auto" />
    </div>
  );
}
