import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { disablePush, enablePush, pushEnabled, pushSupported } from "./push";

export function LivePush({ publicKey }: { publicKey: string | null }) {
  const { t } = useI18n();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => void pushEnabled().then(setOn, () => setOn(false)), []);
  if (!publicKey) return <p className="text-xs">{t("Push notifications are not set up yet.")}</p>;
  if (!pushSupported())
    return (
      <p className="text-xs">
        {t("This browser cannot receive push. On iPhone, add the app to your Home Screen first.")}
      </p>
    );
  const toggle = async () => {
    setBusy(true);
    setProblem("");
    try {
      if (on) await disablePush();
      else await enablePush(publicKey);
      setOn(await pushEnabled());
    } catch (e) {
      setProblem(
        e instanceof Error && e.message === "permission_denied"
          ? t("Your browser blocked notifications for this site.")
          : t("Notifications could not be turned on."),
      );
    }
    setBusy(false);
  };
  return (
    <div className="grid justify-items-start gap-1 text-sm">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void toggle()}>
        {on ? t("Turn off notifications on this device") : t("Notify me on this device")}
      </Button>
      <p className="text-xs text-muted-foreground">
        {t("Only the title is shown, and it may appear on your lock screen.")}
      </p>
      {problem && <p role="status">{problem}</p>}
    </div>
  );
}
