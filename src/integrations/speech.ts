/** The browser's own speech recognition and synthesis. Nothing here is a Trinity service. */
export type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

function engine() {
  const w = window as RecognitionWindow;
  return w.isSecureContext ? (w.SpeechRecognition ?? w.webkitSpeechRecognition) : undefined;
}
export const recognitionAvailable = () => Boolean(engine());
export const speechLanguage = () => (navigator.language.startsWith("es") ? "es-ES" : "en-US");

/** One utterance, final result only. */
export function createRecognition(language: string): Recognition | null {
  const Engine = engine();
  if (!Engine) return null;
  const recognition = new Engine();
  recognition.lang = language;
  recognition.continuous = false;
  recognition.interimResults = false;
  return recognition;
}

export function speak(text: string, language: string, done?: () => void) {
  if (!("speechSynthesis" in window)) return done?.();
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language;
  if (done) utterance.onend = utterance.onerror = () => done();
  window.speechSynthesis.speak(utterance);
}
export function silence() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}
