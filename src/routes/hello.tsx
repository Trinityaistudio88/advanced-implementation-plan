import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PLAYS, playRequest } from "@/domain/plays";
import { useI18n } from "@/i18n";
import { speak } from "@/integrations/speech";
import { AreaPicker } from "@/personalization/ForYou";
import { TrinityPulse } from "@/pulse/TrinityPulse";
import { services } from "@/services";
import { markMet } from "@/shell/after-welcome";
import { useApp } from "@/store/store";

export const Route = createFileRoute("/hello")({
  head: () => ({ meta: [{ title: "Hello — TRINITY ONE" }] }),
  component: Hello,
});

// Short enough for the whole request to travel to the home screen in its address.
const TODAY_LIMIT = 160;

function Hello() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const name = useApp((s) => s.customer.name);
  const [step, setStep] = useState(0);
  const [today, setToday] = useState("");
  const l = lang === "es" ? "es" : "en";
  const planDay = PLAYS.find((p) => p.id === "plan-day")!;

  function leave(ask?: string) {
    markMet();
    void navigate({ to: "/", search: ask ? { ask } : {} });
  }
  function finish() {
    const ask = playRequest(planDay, { list: today }, l);
    if (!ask) return;
    // Speaking must start inside the tap, or phones stay silent.
    speak(
      name.trim()
        ? t("Nice to meet you, {name}. Here is your plan for today.", { name: name.trim() })
        : t("Nice to meet you. Here is your plan for today."),
      l === "es" ? "es-ES" : "en-US",
    );
    leave(ask);
  }

  const questions = [
    {
      title: t("What should I call you?"),
      body: (
        <Input
          autoFocus
          aria-label={t("Your first name")}
          placeholder={t("Your first name")}
          value={name}
          maxLength={40}
          onChange={(e) => services.profile.updateCustomer({ name: e.target.value })}
        />
      ),
    },
    { title: t("What matters most to you right now?"), body: <AreaPicker /> },
    {
      title: t("What is on your plate today?"),
      body: (
        <Input
          autoFocus
          aria-label={t("What is on your plate today?")}
          placeholder={planDay.fields[0]!.example[l]}
          value={today}
          maxLength={TODAY_LIMIT}
          onChange={(e) => setToday(e.target.value)}
        />
      ),
    },
  ];
  const last = step === questions.length - 1;
  const question = questions[step]!;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center px-6 pt-safe pb-safe text-center">
      <TrinityPulse state="idle" className="mt-6 w-56" />
      <p className="text-xs text-muted-foreground" role="status">
        {t("{done} of {total}", { done: step + 1, total: questions.length })}
      </p>
      <form
        className="mt-3 grid w-full gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (last) finish();
          else setStep(step + 1);
        }}
      >
        <h1 key={step} className="font-display rise text-3xl text-balance">
          {question.title}
        </h1>
        <div>{question.body}</div>
        <Button type="submit" size="lg" className="rounded-full" disabled={last && !today.trim()}>
          {last ? t("Make my plan") : t("Next")}
        </Button>
      </form>
      <Button variant="ghost" className="mt-2" onClick={() => leave()}>
        {t("Skip for now")}
      </Button>
    </main>
  );
}
