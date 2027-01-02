import { useEffect, useRef, useState } from "react";
import { ArrowUp, Camera, Mic, Paperclip, Square, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { createRecognition, type Recognition } from "@/integrations/speech";
import { useApp, useLive } from "@/store/store";

export interface Attachment {
  name: string;
  size: number;
}

/**
 * Text, voice, attachment and camera entry points.
 * Files stay on the device: only their name is shown in the demonstration.
 */
/** Set when a message is sent, so the message box keeps focus when the screen switches to the conversation. */
let keepFocus = false;

export function Composer({
  busy,
  onSend,
  onStop,
  className,
}: {
  busy: boolean;
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop: () => void;
  className?: string;
}) {
  const { t, lang: language } = useI18n();
  const name = useApp((s) => s.assistant.name);
  const voiceEnabled = useApp((s) => s.assistant.voice.enabled);
  const paused = useApp((s) => s.paused);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const live = useLive();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => recognition.current?.abort(), []);

  useEffect(() => {
    if (!keepFocus) return;
    keepFocus = false;
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const submit = () => {
    const value = text.trim();
    if (!value || busy) return;
    keepFocus = document.activeElement === inputRef.current;
    onSend(value, files);
    setText("");
    setFiles([]);
  };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    setFiles((cur) =>
      [...cur, ...Array.from(list).map((f) => ({ name: f.name, size: f.size }))].slice(0, 5),
    );
  };

  /** Signed in, the mic dictates for real; the sample sentence belongs to the demonstration only. */
  const dictate = () => {
    if (listening) return recognition.current?.stop();
    const engine = createRecognition(language === "es" ? "es-ES" : "en-US");
    if (!engine) {
      toast(t("Voice is not available in this browser"));
      return;
    }
    recognition.current = engine;
    engine.onresult = (event) => {
      const heard = event.results[0]?.[0]?.transcript.trim();
      if (heard) setText((cur) => (cur ? `${cur} ${heard}` : heard));
    };
    engine.onerror = (event) => {
      if (event?.error === "not-allowed" || event?.error === "service-not-allowed")
        toast.error(t("Microphone unavailable. Check its permission."));
    };
    engine.onend = () => {
      recognition.current = null;
      setListening(false);
      inputRef.current?.focus();
    };
    setListening(true);
    engine.start();
  };

  const voice = () => {
    if (!voiceEnabled) {
      toast(t("Voice is turned off"), { description: t("Turn it on in Settings → Assistant.") });
      return;
    }
    if (live) return dictate();
    if (listening) return;
    setListening(true);
    services.assistant.setPulse("listening");
    toast(t("Voice demonstration"), {
      description: t(
        "The microphone is not used in this release. A sample request is entered for you.",
      ),
    });
    window.setTimeout(() => {
      setListening(false);
      services.assistant.setPulse(paused ? "offline" : "idle");
      setText((cur) => cur || t("Organize my day"));
      inputRef.current?.focus();
    }, 2400);
  };

  return (
    <form
      className={cn(
        "surface surface-lit rounded-[1.75rem] p-2 shadow-float backdrop-blur-2xl has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-ring",
        className,
      )}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {files.length ? (
        <ul className="flex flex-wrap gap-1.5 px-2 pb-1 pt-2">
          {files.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-secondary py-1 pl-3 pr-1 text-xs"
            >
              <span className="max-w-40 truncate">{f.name}</span>
              <button
                type="button"
                aria-label={t("Remove {name}", { name: f.name })}
                onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}
                className="flex size-6 cursor-pointer items-center justify-center rounded-full hover:bg-accent"
              >
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <label htmlFor="composer" className="sr-only">
        {t("Message {name}", { name })}
      </label>
      <textarea
        id="composer"
        ref={inputRef}
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={listening ? t("Listening…") : t("Ask {name} anything", { name })}
        className="field-sizing-content block max-h-40 min-h-12 w-full resize-none bg-transparent px-3.5 py-3 text-base outline-hidden placeholder:text-muted-foreground"
      />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center">
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Attach a file")}
            onClick={() => fileRef.current?.click()}
          >
            <Paperclip aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Take or choose a photo")}
            onClick={() => cameraRef.current?.click()}
          >
            <Camera aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t(live ? "Dictate a message" : "Voice (demonstration)")}
            aria-pressed={listening}
            onClick={voice}
            className={cn(listening && "text-primary-text")}
          >
            <Mic aria-hidden />
          </Button>
        </div>
        {busy ? (
          <Button
            type="button"
            size="icon"
            variant="secondary"
            aria-label={t("Stop")}
            onClick={onStop}
          >
            <Square aria-hidden />
          </Button>
        ) : (
          <Button type="submit" size="icon" aria-label={t("Send")} disabled={!text.trim()}>
            <ArrowUp aria-hidden />
          </Button>
        )}
      </div>
    </form>
  );
}
