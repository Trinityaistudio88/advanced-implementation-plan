import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
/** The manual steps, shared by the install page and the public link. */
export const HOME_SCREEN_STEPS = {
  android:
    "In Chrome, open the menu and choose “Install app” or “Add to Home screen”. It needs a current browser and an internet connection.",
  iphone:
    "In Safari, tap Share and then “Add to Home Screen”. It needs a current version of iOS and an internet connection.",
} as const;

/** Shows a real supported browser prompt; does not claim installation merely from a click. */
export function InstallPrompt() {
  const { t } = useI18n();
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const check = () =>
      setInstalled(
        window.matchMedia("(display-mode: standalone)").matches ||
          (navigator as Navigator & { standalone?: boolean }).standalone === true,
      );
    check();
    const listener = (e: Event) => {
      const install = e as InstallEvent;
      if (typeof install.prompt !== "function") return;
      e.preventDefault();
      setEvent(install);
    };
    const completed = () => {
      setEvent(null);
      setInstalled(true);
      setMessage("");
    };
    window.addEventListener("beforeinstallprompt", listener);
    window.addEventListener("appinstalled", completed);
    return () => {
      window.removeEventListener("beforeinstallprompt", listener);
      window.removeEventListener("appinstalled", completed);
    };
  }, []);
  return (
    <section className="surface grid gap-2 p-5">
      <h3 className="font-semibold">{t("Install on this device")}</h3>
      {installed ? (
        <p role="status">
          {t("Running in installed app mode or installation reported by browser.")}
        </p>
      ) : event ? (
        <Button
          onClick={() => {
            const prompt = event;
            setEvent(null);
            void prompt
              .prompt()
              .then(() => prompt.userChoice)
              .then((choice) =>
                setMessage(choice.outcome === "accepted" ? "accepted" : "dismissed"),
              )
              .catch(() => setMessage("unavailable"));
          }}
        >
          {t("Open browser install prompt")}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t(
            "Use your browser’s Add to Home Screen or Install app menu if available. Safari uses Share.",
          )}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message === "accepted"
            ? t("Installation requested. Check your device home screen.")
            : message === "dismissed"
              ? t("Installation dismissed")
              : t("Install prompt unavailable")}
        </p>
      )}
    </section>
  );
}
