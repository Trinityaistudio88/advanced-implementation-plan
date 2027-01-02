import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Pill } from "@/design-system/ui";
import { deviceReadiness, type DeviceCheck } from "@/domain/device-readiness";
import { useI18n } from "@/i18n";

export function DeviceReadiness() {
  const { t } = useI18n();
  const [report, setReport] = useState<ReturnType<typeof deviceReadiness> | null>(null);
  const labels: Record<DeviceCheck, string> = {
    secureContext: t("Secure connection"),
    installedMode: t("Installed app display mode"),
    serviceWorker: t("Service worker support"),
    push: t("Push notification API"),
    microphoneCamera: t("Camera and microphone API"),
    screenCapture: t("Screen capture API"),
    speechRecognition: t("Speech recognition API"),
    speechSynthesis: t("Speech synthesis API"),
    share: t("Device share API"),
  };
  function inspect() {
    setReport(
      deviceReadiness({
        secureContext: window.isSecureContext,
        installedMode:
          (typeof window.matchMedia === "function" &&
            window.matchMedia("(display-mode: standalone)").matches) ||
          (navigator as Navigator & { standalone?: boolean }).standalone === true,
        serviceWorker: "serviceWorker" in navigator,
        push: "PushManager" in window && "Notification" in window,
        microphoneCamera: typeof navigator.mediaDevices?.getUserMedia === "function",
        screenCapture: typeof navigator.mediaDevices?.getDisplayMedia === "function",
        speechRecognition: "SpeechRecognition" in window || "webkitSpeechRecognition" in window,
        speechSynthesis: "speechSynthesis" in window,
        share: typeof navigator.share === "function",
      }),
    );
  }
  return (
    <section className="surface grid gap-3 p-5">
      <h3 className="font-semibold">{t("Check this device")}</h3>
      <p className="text-sm text-muted-foreground">
        {t(
          "Checks browser support locally. No permissions are requested, no data is sent, and this is not physical-device certification.",
        )}
      </p>
      <Button variant="outline" className="h-auto whitespace-normal py-2" onClick={inspect}>
        {t("Run device readiness check")}
      </Button>
      {report && (
        <>
          <ul className="grid gap-2" aria-live="polite">
            {report.checks.map((check) => (
              <li key={check.key} className="flex items-center justify-between gap-2">
                <span className="text-sm">{labels[check.key]}</span>
                <Pill tone={check.detected ? "success" : "neutral"}>
                  {check.detected ? t("Detected") : t("Not detected")}
                </Pill>
              </li>
            ))}
          </ul>
          <details>
            <summary className="cursor-pointer text-sm font-medium">
              {t("View local diagnostic report")}
            </summary>
            <pre className="mt-2 overflow-auto whitespace-pre-wrap break-words rounded border p-2 text-xs">
              {JSON.stringify(report, null, 2)}
            </pre>
          </details>
        </>
      )}
    </section>
  );
}
