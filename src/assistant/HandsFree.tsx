import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { activeScope, inScope } from "@/domain/context";
import {
  isBriefRequest,
  isStopRequest,
  spokenBrief,
  voiceContextAllowed,
  wakeCommand,
} from "@/domain/handsfree";
import { useI18n } from "@/i18n";
import { OrbStage } from "@/pulse/OrbStage";
import { TrinityPulse } from "@/pulse/TrinityPulse";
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
  const [caption, setCaption] = useState({ you: "", trinity: "" });
  const scope = useApp((s) => activeScope(s.context));
  const paused = useApp((s) => s.paused);
  const approvals = useApp(
    (s) =>
      inScope(s.approvals, activeScope(s.context)).filter((a) => a.status === "pending").length,
  );
  const seenApprovals = useRef(approvals);
  // Bumped on every stop or interruption, so anything still in flight is ignored.
  const session = useRef(0);
  const recognition = useRef<Recognition | null>(null);
  const request = useRef<AbortController | null>(null);
  const voiceScope = useRef(scope);
  const language = lang === "es" ? "es-ES" : "en-US";

  function halt() {
    session.current++;
    request.current?.abort();
    request.current = null;
    recognition.current?.abort();
    recognition.current = null;
    silence();
    services.assistant.setPulse("idle");
  }
  function stop(reason = "") {
    halt();
    setPhase("off");
    setNote(reason);
  }
  function currentScopeAllowed() {
    const state = getState();
    return voiceContextAllowed({
      hidden: document.hidden,
      paused: state.paused,
      currentScope: activeScope(state.context),
      sessionScope: voiceScope.current,
    });
  }
  function say(text: string, then: () => void) {
    if (!currentScopeAllowed()) return stop();
    const id = session.current;
    setPhase("speaking");
    setCaption((c) => ({ ...c, trinity: text }));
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
    if (!currentScopeAllowed()) return stop();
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
      if (!currentScopeAllowed()) return stop();
      const command = addressed ? heard.trim() || null : wakeCommand(heard);
      if (command === null) {
        window.setTimeout(() => id === session.current && listen(), 400);
        return;
      }
      if (command) setCaption({ you: command, trinity: "" });
      if (command === "") return say(t("Yes?"), () => listen(true));
      if (isStopRequest(command)) return stop();
      if (isBriefRequest(command)) return say(brief(), () => listen());
      setPhase("thinking");
      const controller = new AbortController();
      request.current = controller;
      services.assistant
        .send({
          text: command,
          signal: controller.signal,
          onDelta: (text) => {
            if (id === session.current && currentScopeAllowed())
              setCaption((c) => ({ ...c, trinity: text }));
          },
        })
        .then(
          (reply) => {
            if (id !== session.current || !currentScopeAllowed()) return;
            request.current = null;
            say(reply?.text ?? t("I could not answer that."), () => listen());
          },
          () => {
            if (id !== session.current || !currentScopeAllowed()) return;
            request.current = null;
            say(t("I could not answer that."), () => listen());
          },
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

  // Stop before a previous workspace can continue speaking or sending requests.
  useEffect(() => {
    if (phase !== "off" && (paused || voiceScope.current !== scope)) {
      stop(t("Voice stopped because the workspace changed or is paused."));
      setCaption({ you: "", trinity: "" });
    }
  }, [paused, scope, phase]);

  // The orb shows what hands-free is doing.
  useEffect(() => {
    if (phase === "off") return;
    services.assistant.setPulse(
      phase === "speaking" ? "speaking" : phase === "thinking" ? "processing" : "listening",
    );
  }, [phase]);

  // Speaks up on its own when something new needs a decision. It never approves by voice.
  useEffect(() => {
    const added = approvals > seenApprovals.current;
    seenApprovals.current = approvals;
    if (!added || phase !== "waiting" || !currentScopeAllowed()) return;
    halt();
    say(t("Something new is waiting for your approval."), () => listen());
  }, [approvals]);

  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    if (phase === "off") return;
    setClock(new Date());
    const timer = window.setInterval(() => setClock(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, [phase]);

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
            disabled={paused}
            onClick={() => {
              // Speaking inside the tap lets iOS play the later answers.
              halt();
              voiceScope.current = scope;
              seenApprovals.current = approvals;
              setCaption({ you: "", trinity: "" });
              setNote("");
              if (!currentScopeAllowed())
                return stop(t("Voice is unavailable while JARVIS is paused."));
              say(brief(), () => listen());
            }}
          >
            {t("Start hands-free")}
          </Button>
          {note && <p role="status">{note}</p>}
        </div>
      )}
      <Button
        size="icon"
        className="size-14 rounded-full shadow-float"
        aria-label={t("Hands-free voice")}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Mic aria-hidden />
      </Button>
      <Dialog.Root
        open={phase !== "off"}
        onOpenChange={(next) => {
          if (next) return;
          stop();
          setOpen(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 overflow-y-auto bg-background px-6 py-10 text-center"
          >
            <div aria-hidden className="ambient" />
            <Dialog.Title className="eyebrow">{t("Jarvis mode")}</Dialog.Title>
            <p className="font-display text-5xl tabular-nums">
              {clock.toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" })}
            </p>
            <OrbStage>
              <TrinityPulse className="w-[min(72vw,24rem,42dvh)]" />
            </OrbStage>
            <p role="status" className="text-lg font-semibold">
              {labels[phase]}
            </p>
            <div
              className="grid max-w-xl gap-2"
              aria-live={phase === "thinking" ? "off" : "polite"}
            >
              {caption.you && <p className="text-sm text-muted-foreground">{caption.you}</p>}
              {caption.trinity && (
                <p className="font-editorial line-clamp-6 text-2xl">{caption.trinity}</p>
              )}
            </div>
            {(phase === "speaking" || phase === "waiting") && (
              <Button
                className="min-h-12 rounded-full px-6"
                onClick={() => {
                  halt();
                  setCaption({ you: "", trinity: "" });
                  listen(true);
                }}
              >
                <Mic aria-hidden /> {t("Interrupt and ask")}
              </Button>
            )}
            <Dialog.Close asChild>
              <Button variant="outline" className="min-h-12 rounded-full px-6">
                <Square aria-hidden /> {t("Stop hands-free")}
              </Button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
