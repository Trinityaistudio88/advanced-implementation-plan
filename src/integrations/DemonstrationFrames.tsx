import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { acceptsScreenshot, SCREEN_CAPTURE_LIMIT, watchScreen } from "./attachments";

function Preview({ frame, index }: { frame: Blob; index: number }) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(frame);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [frame]);
  return url ? (
    <img
      src={url}
      alt={t("Step {n}", { n: index + 1 })}
      className="h-24 rounded border object-contain"
    />
  ) : null;
}

/** Local-only screen stills. Sharing is explicitly started, capped, and stopped before model use. */
export function DemonstrationFrames({
  frames,
  onChange,
  busy,
  onRecordingChange,
}: {
  frames: Blob[];
  onChange: (next: Blob[]) => void;
  busy: boolean;
  onRecordingChange: (active: boolean) => void;
}) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<"off" | "choosing" | "active" | "stopping">("off");
  const [mode, setMode] = useState<"changes" | "manual">("changes");
  const [fileError, setFileError] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const requested = useRef(false);
  const latest = useRef(frames);
  latest.current = frames;
  const recording = phase !== "off";
  const full = busy || frames.length >= SCREEN_CAPTURE_LIMIT;
  useEffect(
    () => () => {
      const active = controller.current;
      controller.current = null;
      active?.abort();
      if (active) onRecordingChange(false);
    },
    [onRecordingChange],
  );
  useEffect(() => {
    if (busy && controller.current) controller.current.abort();
  }, [busy]);
  const record = () => {
    if (controller.current || full) return;
    const stop = new AbortController();
    controller.current = stop;
    requested.current = false;
    setPhase("choosing");
    onRecordingChange(true);
    void watchScreen({
      mode,
      limit: SCREEN_CAPTURE_LIMIT - frames.length,
      signal: stop.signal,
      takeFrame: () => {
        const take = requested.current;
        requested.current = false;
        return take;
      },
      onReady: () => {
        if (controller.current === stop && !stop.signal.aborted) setPhase("active");
      },
      onFrame: (frame) => {
        if (controller.current !== stop || stop.signal.aborted) return;
        latest.current = [...latest.current, frame].slice(0, SCREEN_CAPTURE_LIMIT);
        onChange(latest.current);
      },
    })
      .catch(() => {})
      .finally(() => {
        if (controller.current !== stop) return;
        controller.current = null;
        setPhase("off");
        onRecordingChange(false);
      });
  };
  const canCapture = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
  return (
    <div className="grid gap-3 text-sm">
      <p className="text-muted-foreground">
        {t("Add up to 4 screenshots. Hide passwords and card numbers first.")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("Screen sharing stops after 2 minutes or 4 stills. No audio or video is saved or sent.")}
      </p>
      <label className="grid gap-1">
        {t("Screenshots of the steps")}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          disabled={full || recording}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            setFileError(
              files.some((f) => !acceptsScreenshot(f)) ||
                files.length > SCREEN_CAPTURE_LIMIT - frames.length,
            );
            onChange(
              [...frames, ...files.filter(acceptsScreenshot)].slice(0, SCREEN_CAPTURE_LIMIT),
            );
            e.target.value = "";
          }}
        />
      </label>
      {fileError && (
        <p role="alert">
          {t("Some images were skipped: use supported images up to 10 MB and no more than four.")}
        </p>
      )}
      {canCapture && (
        <>
          <label className="grid gap-1">
            {t("Screen capture mode")}
            <select
              className="rounded-md border bg-background p-2"
              value={mode}
              disabled={recording || busy}
              onChange={(e) => setMode(e.target.value === "manual" ? "manual" : "changes")}
            >
              <option value="changes">{t("Automatic change detection")}</option>
              <option value="manual">{t("Manual capture")}</option>
            </select>
          </label>
          {!recording && (
            <Button type="button" size="sm" variant="outline" disabled={full} onClick={record}>
              {t("Record my steps")}
            </Button>
          )}
        </>
      )}
      {recording && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-destructive">
          <span aria-hidden className="size-3 animate-pulse rounded-full bg-destructive" />
          {phase === "choosing"
            ? t("Choose a screen in the browser picker.")
            : phase === "stopping"
              ? t("Stopping screen sharing…")
              : mode === "manual"
                ? t("Screen shared. Capture only the steps you choose.")
                : t("Recording your screen: a still is kept when it changes.")}
          {phase === "active" && mode === "manual" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={full}
              onClick={() => {
                requested.current = true;
              }}
            >
              {t("Capture next step")}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={phase === "stopping"}
            onClick={() => {
              setPhase("stopping");
              controller.current?.abort();
            }}
          >
            {t("Stop recording")}
          </Button>
        </div>
      )}
      <p className="text-sm">{t("{n} of 4 screenshots", { n: frames.length })}</p>
      <ul className="flex flex-wrap gap-2">
        {frames.map((frame, i) => (
          <li key={i} className="grid justify-items-center gap-1">
            <Preview frame={frame} index={i} />
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t("Remove screenshot {n}", { n: i + 1 })}
              disabled={busy || recording}
              onClick={() => onChange(frames.filter((_, x) => x !== i))}
            >
              ×
            </Button>
          </li>
        ))}
      </ul>
      {!!frames.length && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={recording || busy}
          onClick={() => onChange([])}
        >
          {t("Clear screenshots")}
        </Button>
      )}
    </div>
  );
}
