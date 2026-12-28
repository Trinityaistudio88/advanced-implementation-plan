import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { acceptsTextFile, validDocumentContext } from "@/domain/document-context";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
type DocumentAttachment = { name: string; text: string };

export function LiveComposerTools({
  busy,
  document,
  onDocument,
  onTranscript,
}: {
  busy: boolean;
  document: DocumentAttachment | null;
  onDocument: (document: DocumentAttachment | null) => void;
  onTranscript: (transcript: string) => void;
}) {
  const { t } = useI18n();
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [listening, setListening] = useState(false);
  const [language, setLanguage] = useState("en-US");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const readId = useRef(0);

  useEffect(() => {
    const w = window as RecognitionWindow;
    setVoiceAvailable(
      Boolean(w.isSecureContext && (w.SpeechRecognition || w.webkitSpeechRecognition)),
    );
    setLanguage(navigator.language.startsWith("es") ? "es-ES" : "en-US");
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
    const w = window as RecognitionWindow;
    const Engine = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!w.isSecureContext || !Engine) return;
    const engine = new Engine();
    recognition.current = engine;
    engine.lang = language;
    engine.continuous = false;
    engine.interimResults = false;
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
    if (!acceptsTextFile(file.name, file.size)) {
      setError(t("Choose a small TXT, MD, CSV or JSON document."));
      return;
    }
    const attempt = ++readId.current;
    setReading(true);
    try {
      const text = await file.text();
      if (!text.trim() || !validDocumentContext(text)) throw new Error("invalid_document");
      if (attempt === readId.current) onDocument({ name: file.name, text });
    } catch {
      if (attempt === readId.current) setError(t("Document is empty, too large or unreadable."));
    } finally {
      if (attempt === readId.current) setReading(false);
    }
  }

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
      <label className="grid gap-1 text-sm">
        {t("Attach a plain-text document")}
        <input
          type="file"
          accept=".txt,.md,.csv,.json"
          disabled={busy || reading}
          className="max-w-full text-xs"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void attach(file);
          }}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        {t("Up to 8,000 characters. The selected text is sent only when you submit your request.")}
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
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
