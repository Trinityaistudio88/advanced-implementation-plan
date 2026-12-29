import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { watchScreen } from "./attachments";

/** Screenshots of steps the owner performed. They stay on the device until a draft is asked for. */
export function DemonstrationFrames({
  frames,
  onChange,
  busy,
}: {
  frames: Blob[];
  onChange: (next: Blob[]) => void;
  busy: boolean;
}) {
  const { t } = useI18n();
  const previews = useMemo(() => frames.map((f) => URL.createObjectURL(f)), [frames]);
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);
  const full = busy || frames.length >= 4;
  const [recording, setRecording] = useState<AbortController | null>(null);
  // Frames arrive while recording, so they are appended to the latest list, not a stale one.
  const latest = useRef(frames);
  latest.current = frames;
  useEffect(() => () => recording?.abort(), [recording]);
  const record = () => {
    const stop = new AbortController();
    setRecording(stop);
    void watchScreen({
      limit: 4 - frames.length,
      signal: stop.signal,
      onFrame: (frame) => {
        latest.current = [...latest.current, frame].slice(0, 4);
        onChange(latest.current);
      },
    })
      // Closing the browser's picker is a normal choice, not an error.
      .catch(() => {})
      .finally(() => setRecording(null));
  };
  // Phones offer no screen capture to web pages; there the screenshots are picked as files.
  const canCapture = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
  return (
    <div className="grid gap-2 text-sm">
      <p className="text-muted-foreground">
        {t("Add up to 4 screenshots. Hide passwords and card numbers first.")}
      </p>
      <label className="grid gap-1">
        {t("Screenshots of the steps")}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          disabled={full}
          onChange={(e) => {
            onChange([...frames, ...Array.from(e.target.files ?? [])].slice(0, 4));
            e.target.value = "";
          }}
        />
      </label>
      {canCapture && !recording && (
        <Button type="button" size="sm" variant="outline" disabled={full} onClick={record}>
          {t("Record my steps")}
        </Button>
      )}
      {recording && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-destructive">
          <span aria-hidden className="size-3 animate-pulse rounded-full bg-destructive" />
          {t("Recording your screen: a still is kept when it changes.")}
          <Button type="button" size="sm" variant="outline" onClick={() => recording.abort()}>
            {t("Stop recording")}
          </Button>
        </div>
      )}
      <ul className="flex flex-wrap gap-2">
        {previews.map((url, i) => (
          <li key={url} className="grid justify-items-center gap-1">
            <img
              src={url}
              alt={t("Step {n}", { n: i + 1 })}
              className="h-20 rounded border object-contain"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`${t("Remove")} ${i + 1}`}
              onClick={() => onChange(frames.filter((_, x) => x !== i))}
            >
              ×
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
