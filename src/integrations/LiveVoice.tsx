import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { rememberTurn, type Turn } from "@/domain/media";
import {
  createRecognition,
  recognitionAvailable,
  silence,
  speak,
  speechLanguage,
  type Recognition,
} from "./speech";

type Phase = "off" | "listening" | "thinking" | "speaking";

/** Hands-free turns: listen, ask, read the answer aloud, listen again. */
export function LiveVoice({
  ask,
  disabled,
}: {
  ask: (question: string, history: Turn[]) => Promise<string>;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const [available, setAvailable] = useState(false);
  const [phase, setPhase] = useState<Phase>("off");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [note, setNote] = useState("");
  // Bumped on every stop, so anything still in flight is ignored.
  const session = useRef(0);
  const recognition = useRef<Recognition | null>(null);

  function stop(reason = "") {
    session.current++;
    recognition.current?.abort();
    recognition.current = null;
    silence();
    setPhase("off");
    setNote(reason);
  }

  useEffect(() => {
    setAvailable(recognitionAvailable() && "speechSynthesis" in window);
    // The microphone never stays on in a tab the person has left.
    const hidden = () => document.hidden && stop();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      session.current++;
      recognition.current?.abort();
      silence();
    };
  }, []);

  function listen(id: number, history: Turn[]) {
    if (id !== session.current) return;
    const language = speechLanguage();
    const engine = createRecognition(language);
    if (!engine) return stop();
    recognition.current = engine;
    let heard = "";
    engine.onresult = (event) => {
      heard = event.results[0]?.[0]?.transcript ?? "";
    };
    engine.onerror = () => {
      if (id === session.current) stop(t("Microphone unavailable. Check its permission."));
    };
    engine.onend = () => {
      if (id !== session.current) return;
      if (!heard) return stop(t("Conversation ended after silence."));
      setPhase("thinking");
      ask(heard, history).then(
        (answer) => {
          if (id !== session.current) return;
          const next = rememberTurn(history, heard, answer);
          setTurns(next);
          setPhase("speaking");
          speak(answer, language, () => listen(id, next));
        },
        (error: unknown) => {
          if (id !== session.current) return;
          stop(t("Conversation stopped.") + " " + (error instanceof Error ? error.message : ""));
        },
      );
    };
    setPhase("listening");
    try {
      engine.start();
    } catch {
      stop(t("Microphone unavailable. Check its permission."));
    }
  }

  const labels: Record<Exclude<Phase, "off">, string> = {
    listening: t("Listening…"),
    thinking: t("Thinking…"),
    speaking: t("Speaking…"),
  };
  if (!available)
    return (
      <p className="text-xs text-muted-foreground">
        {t("Voice conversation is not supported in this browser.")}
      </p>
    );
  return (
    <div className="grid gap-2 rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">
        {t(
          "Voice conversation uses your browser's speech service. Each turn is one AI request. Attachments and memories are not included.",
        )}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={phase === "off" && disabled}
        onClick={() => {
          if (phase !== "off") return stop();
          // Speaking inside the tap lets iOS play the later answers.
          speak("", speechLanguage());
          setNote("");
          setTurns([]);
          listen(++session.current, []);
        }}
      >
        {phase === "off" ? t("Start voice conversation") : t("End voice conversation")}
      </Button>
      <p role="status" className="text-xs">
        {phase === "off" ? note : labels[phase]}
      </p>
      {turns.map((turn, index) => (
        <div key={index} className="text-sm">
          <p className="font-medium">{turn.question}</p>
          <p className="whitespace-pre-wrap text-muted-foreground">{turn.answer}</p>
        </div>
      ))}
    </div>
  );
}
