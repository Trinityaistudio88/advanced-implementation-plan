import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { acceptsTextFile, validDocumentContext } from "@/domain/document-context";
import { acceptsPdf, type ImageInput } from "@/domain/media";
import { readImage, readPdf } from "./attachments";
import {
  createRecognition,
  recognitionAvailable,
  speechLanguage,
  type Recognition,
} from "./speech";

type DocumentAttachment = { name: string; text: string };

export function LiveComposerTools({
  busy,
  document,
  onDocument,
  image,
  onImage,
  onTranscript,
}: {
  busy: boolean;
  document: DocumentAttachment | null;
  onDocument: (document: DocumentAttachment | null) => void;
  /** Screens whose request cannot carry a picture leave these out. */
  image?: ImageInput | null;
  onImage?: (image: ImageInput | null) => void;
  onTranscript: (transcript: string) => void;
}) {
  const { t } = useI18n();
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [listening, setListening] = useState(false);
  const [language, setLanguage] = useState("en-US");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reading, setReading] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const readId = useRef(0);

  useEffect(() => {
    setVoiceAvailable(recognitionAvailable());
    setLanguage(speechLanguage());
    return () => {
      readId.current++;
      if (recognition.current) {
        recognition.current.onresult = null;
        recognition.current.onerror = null;
        recognition.current.onend = null;
        recognition.current.abort();
        recognition.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (busy && recognition.current) {
      recognition.current.onresult = null;
      recognition.current.abort();
    }
  }, [busy]);

  function start() {
    if (busy || recognition.current) return;
    setError("");
    const engine = createRecognition(language);
    if (!engine) return;
    recognition.current = engine;
    engine.onresult = (event) => {
      if (recognition.current !== engine) return;
      const transcript = event.results[0]?.[0]?.transcript;
      if (transcript) onTranscript(transcript);
    };
    engine.onerror = () => {
      setError(t("Dictation unavailable. Check microphone permission or type instead."));
    };
    engine.onend = () => {
      if (recognition.current === engine) recognition.current = null;
      setListening(false);
    };
    try {
      engine.start();
      setListening(true);
    } catch {
      recognition.current = null;
      setListening(false);
      setError(t("Dictation unavailable. Check microphone permission or type instead."));
    }
  }

  async function attach(file: File | undefined) {
    if (!file || busy) return;
    setError("");
    const photo = file.type.startsWith("image/");
    const pdf = acceptsPdf(file.name, file.size);
    if ((photo && !onImage) || (!photo && !pdf && !acceptsTextFile(file.name, file.size))) {
      setError(t("Choose a photo, a PDF, or a small TXT, MD, CSV or JSON document."));
      return;
    }
    const attempt = ++readId.current;
    const current = () => attempt === readId.current;
    setReading(true);
    setNotice("");
    try {
      if (photo && onImage) {
        const read = await readImage(file);
        if (current()) onImage(read);
      } else if (pdf) {
        const read = await readPdf(file);
        if (!current()) return;
        if (read.kind === "image") {
          if (!onImage) throw new Error("no_text");
          onImage(read.image);
          setNotice(t("This PDF has no text, so its first page is attached as a picture."));
        } else {
          onDocument({ name: file.name, text: read.text });
          if (read.truncated) setNotice(t("Only the beginning of this PDF was attached."));
        }
      } else {
        const text = await file.text();
        if (!text.trim() || !validDocumentContext(text)) throw new Error("invalid_document");
        if (current()) onDocument({ name: file.name, text });
      }
    } catch {
      if (current()) setError(t("Document is empty, too large or unreadable."));
    } finally {
      if (current()) setReading(false);
    }
  }

  const picker = (label: string, accept: string, capture?: "environment") => (
    <label className="grid gap-1 text-sm">
      {label}
      <input
        type="file"
        accept={accept}
        capture={capture}
        disabled={busy || reading}
        className="max-w-full text-xs"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          void attach(file);
        }}
      />
    </label>
  );

  return (
    <div className="grid gap-2 rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">
        {t("Dictation uses your browser's speech service. Review your draft before sending.")}
      </p>
      <div className="flex flex-wrap gap-2">
        <select
          aria-label={t("Dictation language")}
          className="rounded-md border bg-background px-2 text-sm"
          value={language}
          disabled={listening || busy}
          onChange={(e) => setLanguage(e.target.value)}
        >
          <option value="en-US">English</option>
          <option value="es-ES">Español</option>
        </select>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !voiceAvailable}
          onClick={() => (listening ? recognition.current?.stop() : start())}
        >
          {listening ? t("Stop dictation") : t("Start dictation")}
        </Button>
      </div>
      {!voiceAvailable && (
        <p className="text-xs text-muted-foreground">{t("Dictation is not supported here.")}</p>
      )}
      {onImage && picker(t("Take a photo"), "image/*", "environment")}
      {onImage
        ? picker(t("Attach a photo or document"), "image/*,.pdf,.txt,.md,.csv,.json")
        : picker(t("Attach a document"), ".pdf,.txt,.md,.csv,.json")}
      <p className="text-xs text-muted-foreground">
        {t(
          "Up to 8,000 characters of text or one picture, sent only when you submit your request.",
        )}
      </p>
      {document && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 break-all text-sm">{document.name}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || reading}
            onClick={() => onDocument(null)}
          >
            {t("Remove document")}
          </Button>
        </div>
      )}
      {image && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <img
            src={`data:${image.mediaType};base64,${image.data}`}
            alt={t("Attached picture")}
            className="max-h-32 rounded-md"
          />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onImage?.(null)}>
            {t("Remove picture")}
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="text-xs">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
