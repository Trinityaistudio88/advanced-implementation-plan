import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { activeScope, inScope } from "@/domain/context";
import { isBriefRequest, isStopRequest, spokenBrief, wakeCommand } from "@/domain/handsfree";
import { useI18n } from "@/i18n";
import {
  createRecognition,
  recognitionAvailable,
  silence,
  speak,
  type Recognition,
} from "@/integrations/speech";
import { services } from "@/services";
import { getState, useApp } from "@/store/store";

type Phase = "off" | "waiting" | "listening" | "thinking" | "speaking";
const BLOCKED = ["not-allowed", "service-not-allowed", "audio-capture"];

/** "Hey Trinity" while the app is open. A web app cannot listen when it is closed or hidden. */
export function HandsFree() {
  const { t, tx, lang } = useI18n();
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("off");
  const [note, setNote] = useState("");
  const approvals = useApp((s) => s.approvals.filter((a) => a.status === "pending").length);
  const seenApprovals = useRef(approvals);
  // Bumped on every stop or interruption, so anything still in flight is ignored.
  const session = useRef(0);
  const recognition = useRef<Recognition | null>(null);
  const language = lang === "es" ? "es-ES" : "en-US";

  function halt() {
    session.current++;
    recognition.current?.abort();
    recognition.current = null;
    silence();
  }
  function stop(reason = "") {
    halt();
    setPhase("off");
    setNote(reason);
  }
  function say(text: string, then: () => void) {
    const id = session.current;
    setPhase("speaking");
    speak(text, language, () => id === session.current && then());
  }

  function brief() {
    const state = getState();
    const scope = activeScope(state.context);
    const now = new Date();
    const insight = inScope(state.insights, scope).find((i) => i.status === "new");
    return spokenBrief(
      {
        name: state.customer.name.trim(),
        hour: now.getHours(),
        today: new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10),
        tasks: inScope(state.items, scope)
          .filter((i) => i.category === "tasks" && i.status === "open")
          .sort((a, b) => (a.date ?? "9").localeCompare(b.date ?? "9"))
          .map((i) => ({ title: tx(i.title), ...(i.date ? { date: i.date } : {}) })),
        approvals: inScope(state.approvals, scope).filter((a) => a.status === "pending").length,
        ...(insight ? { suggestion: tx(insight.noticed) } : {}),
      },
      lang === "es" ? "es" : "en",
    );
  }

  /** addressed: the name was already said, so the next sentence is the request. */
  function listen(addressed = false) {
    const id = session.current;
    const engine = createRecognition(language);
    if (!engine) return stop();
    recognition.current = engine;
    let heard = "";
    engine.onresult = (event) => {
      heard = event.results[0]?.[0]?.transcript ?? "";
    };
    engine.onerror = (event) => {
      // Silence and network hiccups end the turn and are simply retried.
      if (id === session.current && BLOCKED.includes(event?.error ?? ""))
        stop(t("Microphone unavailable. Check its permission."));
    };
    engine.onend = () => {
      if (id !== session.current) return;
      const command = addressed ? heard.trim() || null : wakeCommand(heard);
      if (command === null) {
        window.setTimeout(() => id === session.current && listen(), 400);
        return;
      }
      if (command === "") return say(t("Yes?"), () => listen(true));
      if (isStopRequest(command)) return stop();
      if (isBriefRequest(command)) return say(brief(), () => listen());
      setPhase("thinking");
      services.assistant.send({ text: command, onDelta: () => {} }).then(
        (reply) => {
          if (id !== session.current) return;
          say(reply?.text ?? t("I could not answer that."), () => listen());
        },
        () => id === session.current && say(t("I could not answer that."), () => listen()),
      );
    };
    setPhase(addressed ? "listening" : "waiting");
    try {
      engine.start();
    } catch {
      stop(t("Microphone unavailable. Check its permission."));
    }
  }

  useEffect(() => {
    setAvailable(recognitionAvailable() && "speechSynthesis" in window);
    // The microphone never stays on in an app the person has left.
    const hidden = () => document.hidden && stop();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      halt();
    };
  }, []);

  // Speaks up on its own when something new needs a decision. It never approves by voice.
  useEffect(() => {
    const added = approvals > seenApprovals.current;
    seenApprovals.current = approvals;
    if (!added || phase !== "waiting") return;
    halt();
    say(t("Something new is waiting for your approval."), () => listen());
  }, [approvals]);

  if (!available) return null;
  const labels: Record<Phase, string> = {
    off: "",
    waiting: t("Say “Hey Trinity”"),
    listening: t("Listening…"),
    thinking: t("Thinking…"),
    speaking: t("Speaking…"),
  };
  return (
    <div className="fixed right-4 bottom-[calc(6rem+env(safe-area-inset-bottom,0px))] z-30 grid max-w-[18rem] justify-items-end gap-2 lg:bottom-6">
      {open && phase === "off" && (
        <div className="grid gap-2 rounded-2xl border bg-popover p-4 text-sm text-popover-foreground shadow-float">
          <p>
            {t(
              "While on, your browser's speech service processes what the microphone hears. It works only while this screen is open.",
            )}
          </p>
          <Button
            onClick={() => {
              // Speaking inside the tap lets iOS play the later answers.
              halt();
              setNote("");
              say(brief(), () => listen());
            }}
          >
            {t("Start hands-free")}
          </Button>
          {note && <p role="status">{note}</p>}
        </div>
      )}
      {phase !== "off" && (
        <p role="status" className="rounded-full border bg-popover px-3 py-2 text-xs shadow-float">
          {labels[phase]}
        </p>
      )}
      <Button
        size="icon"
        className="size-12 rounded-full shadow-float"
        aria-label={phase === "off" ? t("Hands-free voice") : t("Stop hands-free")}
        aria-expanded={open}
        onClick={() => {
          if (phase === "off") return setOpen((v) => !v);
          stop();
          setOpen(false);
        }}
      >
        {phase === "off" ? <Mic aria-hidden /> : <Square aria-hidden />}
      </Button>
    </div>
  );
}
