import { useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { captureScreen } from "./attachments";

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
      {canCapture && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={full}
          onClick={() =>
            void captureScreen()
              .then((frame) => onChange([...frames, frame].slice(0, 4)))
              // Closing the browser's picker is a normal choice, not an error.
              .catch(() => {})
          }
        >
          {t("Capture my screen")}
        </Button>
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
