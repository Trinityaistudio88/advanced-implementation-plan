import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ChoiceChip, DemoTag, RadioCard, RovingGroup } from "@/design-system/ui";
import { commandById } from "@/domain/commands";
import { featuresIntroducedBy, TIER_ORDER, TIER_PRICE, tierRank } from "@/domain/entitlements";
import { personalize } from "@/domain/personalization";
import { useI18n } from "@/i18n";
import { LiveAccess } from "@/integrations/LiveAccess";
import { connectLive } from "@/integrations/live/adapter";
import { ProviderCards } from "@/integrations/ProviderCards";
import { TIER_NAME } from "@/licensing/Gate";
import { cn } from "@/lib/utils";
import {
  AutonomyPicker,
  ObjectivePicker,
  PersonalityPicker,
  TuningControls,
} from "@/personalization/pickers";
import { TrinityPulse } from "@/pulse/TrinityPulse";
import { services } from "@/services";
import { Wordmark } from "@/shell/AppShell";
import { useApp } from "@/store/store";

const TOTAL = 8;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const FIRST_ACTIONS = [
  "Organize my day",
  "Help me create a personal goal",
  "Prepare my weekly business priorities",
  "Create a morning briefing routine",
  "Help me organize my projects",
] as const;

function LanguageToggle() {
  const lang = useApp((s) => s.preferences.language);
  return (
    <div
      role="group"
      aria-label="Language / Idioma"
      className="flex rounded-full border border-border p-0.5 text-xs"
    >
      {(["en", "es"] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => services.profile.updatePreferences({ language: l })}
          className={cn(
            "min-h-8 cursor-pointer rounded-full px-3 font-medium uppercase",
            lang === l ? "bg-foreground text-background" : "text-muted-foreground",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function StepFrame({
  step,
  title,
  lead,
  children,
  onBack,
  onNext,
  nextLabel,
  nextDisabled,
  skip,
}: {
  step: number;
  title: string;
  lead: string;
  children: ReactNode;
  onBack: () => void;
  onNext: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  skip?: { label: string; onSkip: () => void };
}) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  // Each new step starts at its heading, for keyboard and screen-reader users.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-safe sm:px-8">
      <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 py-4">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label={t("Back")}>
          <ArrowLeft aria-hidden />
        </Button>
        <div
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={TOTAL}
          aria-valuenow={step}
          aria-label={t("Step {n} of {total}", { n: step, total: TOTAL })}
          className="flex gap-1.5"
        >
          {Array.from({ length: TOTAL }, (_, i) => (
            <span
              key={i}
              className={cn(
                "h-0.5 flex-1 rounded-full transition-colors",
                i < step ? "bg-primary" : "bg-foreground/12",
              )}
            />
          ))}
        </div>
        <LanguageToggle />
      </header>
      <main
        key={step}
        className="flex-1 animate-rise pb-8 pt-6"
        onKeyDown={(e) => {
          // Enter in a plain text field continues, as in any form.
          if (
            e.key === "Enter" &&
            e.target instanceof HTMLInputElement &&
            e.target.dataset["enterNext"] !== undefined &&
            !nextDisabled
          ) {
            e.preventDefault();
            onNext();
          }
        }}
      >
        <p className="eyebrow mb-3">{t("Step {n} of {total}", { n: step, total: TOTAL })}</p>
        <h1
          ref={heading}
          tabIndex={-1}
          className="font-display text-[2.125rem] text-balance outline-hidden sm:text-5xl"
        >
          {title}
        </h1>
        <p className="mt-3 max-w-xl text-[0.9375rem] leading-relaxed text-muted-foreground">
          {lead}
        </p>
        <div className="mt-8">{children}</div>
      </main>
      <footer className="pb-safe sticky bottom-0 -mx-5 border-t border-hairline bg-background/90 px-5 backdrop-blur-xl sm:-mx-8 sm:px-8">
        <div className="flex items-center justify-between gap-3 py-4">
          {skip ? (
            <Button variant="ghost" onClick={skip.onSkip}>
              {skip.label}
            </Button>
          ) : (
            <span />
          )}
          <Button size="lg" onClick={onNext} disabled={nextDisabled}>
            {nextLabel ?? t("Continue")}
            <ArrowRight aria-hidden />
          </Button>
        </div>
      </footer>
    </div>
  );
}

function AccountStep() {
  const { t, tx } = useI18n();
  const customer = useApp((s) => s.customer);
  const tier = useApp((s) => s.license.tier);
  const [mode, setMode] = useState<"create" | "signin" | "recover">("create");
  const [sent, setSent] = useState<"idle" | "sending" | "sent" | "invalid">("idle");
  const [key, setKey] = useState("");
  const [keyState, setKeyState] = useState<"idle" | "checking" | "ok" | "unknown">("idle");

  const send = async () => {
    setSent("sending");
    const result =
      mode === "recover"
        ? await services.license.recover(customer.email)
        : await services.auth.requestEmailLink(customer.email);
    setSent(result.ok ? "sent" : "invalid");
  };
  const activate = async () => {
    setKeyState("checking");
    const result = await services.license.activate(key);
    setKeyState(result.ok ? "ok" : "unknown");
  };

  return (
    <div className="grid gap-8">
      <div role="group" aria-label={t("Account")} className="flex flex-wrap gap-2">
        {(
          [
            ["create", "New customer"],
            ["signin", "Existing customer"],
            ["recover", "Recover purchased access"],
          ] as const
        ).map(([id, label]) => (
          <ChoiceChip
            key={id}
            selected={mode === id}
            onClick={() => {
              setMode(id);
              setSent("idle");
            }}
          >
            {t(label)}
          </ChoiceChip>
        ))}
      </div>

      <div className="grid gap-4">
        {mode !== "recover" ? (
          <div className="grid gap-2">
            <Label htmlFor="ob-name">{t("What should your assistant call you?")}</Label>
            <Input
              id="ob-name"
              data-enter-next
              autoComplete="given-name"
              value={customer.name}
              onChange={(e) => services.profile.updateCustomer({ name: e.target.value })}
              placeholder={t("Your first name")}
              className="h-12"
            />
          </div>
        ) : null}
        <div className="grid gap-2">
          <Label htmlFor="ob-email">{t("Email")}</Label>
          <Input
            id="ob-email"
            data-enter-next
            type="email"
            inputMode="email"
            autoComplete="email"
            value={customer.email}
            onChange={(e) => {
              services.profile.updateCustomer({ email: e.target.value });
              setSent("idle");
            }}
            placeholder="name@example.com"
            className="h-12"
            aria-describedby="ob-email-help"
          />
          <p id="ob-email-help" className="text-xs text-muted-foreground">
            {mode === "recover"
              ? t("Use the email you bought your license with.")
              : t(
                  "Passwordless: you would receive a one-time activation link. No password to remember.",
                )}
          </p>
        </div>
        <div>
          <Button
            variant="secondary"
            onClick={send}
            disabled={sent === "sending" || !customer.email}
          >
            {sent === "sending"
              ? t("Sending…")
              : mode === "recover"
                ? t("Find my purchase")
                : mode === "signin"
                  ? t("Send sign-in link")
                  : t("Send activation link")}
          </Button>
        </div>
        {sent === "sent" ? (
          <p
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-primary/30 bg-primary/8 p-4 text-sm leading-relaxed"
          >
            <MailCheck className="mt-0.5 size-4 shrink-0 text-primary-text" aria-hidden />
            {mode === "recover"
              ? t(
                  "Demonstration: no purchase lookup was performed and no email was sent. In the real product, your license would be restored to this account.",
                )
              : t(
                  "Demonstration: no email was sent. In the real product you would open the link to continue. You can continue now.",
                )}
          </p>
        ) : null}
        {sent === "invalid" ? (
          <p role="alert" className="text-sm text-destructive">
            {t("Enter a valid email address.")}
          </p>
        ) : null}
      </div>

      <div>
        <div className="mb-3 flex items-center gap-3">
          <h2 className="text-base font-semibold">{t("License")}</h2>
          <DemoTag />
        </div>
        <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
          {t(
            "Pick a demonstration license to explore that tier. You can switch at any time without losing anything. Payments are not connected.",
          )}
        </p>
        <RovingGroup role="radiogroup" label={t("License")} className="grid gap-2">
          {TIER_ORDER.map((x) => (
            <RadioCard
              key={x}
              selected={tier === x}
              onSelect={() => void services.license.changeTier(x)}
              title={`TRINITY ONE ${TIER_NAME[x]} — $${TIER_PRICE[x]}`}
              description={featuresIntroducedBy(x)
                .map((e) => tx(e.label))
                .slice(0, 3)
                .join(" · ")}
              icon={<span className="text-[0.625rem] font-bold">{TIER_NAME[x].slice(0, 1)}</span>}
            />
          ))}
        </RovingGroup>
        <details className="group mt-4">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <ChevronDown
              className="size-4 transition-transform group-open:rotate-180"
              aria-hidden
            />
            {t("I have a license key")}
          </summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Input
              aria-label={t("License key")}
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setKeyState("idle");
              }}
              placeholder="TRINITY-DEMO-OMNI"
              className="h-12 font-mono uppercase"
            />
            <Button
              variant="secondary"
              className="h-12"
              onClick={activate}
              disabled={!key || keyState === "checking"}
            >
              {keyState === "checking" ? t("Checking…") : t("Activate")}
            </Button>
          </div>
          {keyState === "ok" ? (
            <p role="status" className="mt-2 flex items-center gap-2 text-sm text-success">
              <CheckCircle2 className="size-4" aria-hidden />
              {t("Demonstration key recognized: {tier}", { tier: TIER_NAME[tier] })}
            </p>
          ) : null}
          {keyState === "unknown" ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {t("This key is not recognized. Demonstration keys look like TRINITY-DEMO-PRO.")}
            </p>
          ) : null}
        </details>
      </div>
    </div>
  );
}

export function Onboarding({ step, onStep }: { step: number; onStep: (step: number) => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const customer = useApp((s) => s.customer);
  const assistant = useApp((s) => s.assistant);
  const prefs = useApp((s) => s.preferences);
  const tier = useApp((s) => s.license.tier);
  const accountReady = customer.name.trim().length > 0 && EMAIL.test(customer.email);
  const [showTuning, setShowTuning] = useState(false);
  const [showAccess, setShowAccess] = useState(false);
  const name = assistant.name.trim() || "Trinity";

  const back = () => onStep(Math.max(1, step - 1));
  const next = () => onStep(Math.min(TOTAL, step + 1));
  const finish = (ask?: string) => {
    if (!assistant.name.trim()) services.profile.updateAssistant({ name: "Trinity" });
    services.profile.completeOnboarding();
    void navigate({ to: "/", search: ask ? { ask } : {} });
  };

  // Later steps need the account details from step 2.
  const blocked = step > 2 && !accountReady;
  const current = blocked ? 2 : step;

  if (current === 1) {
    return (
      <div className="relative isolate overflow-hidden">
        <div
          aria-hidden
          className="horizon top-[calc(100%-5.5rem)] -z-10 sm:top-[calc(100%-7rem)]"
        />
        <div className="relative mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-6 pt-safe">
          <header className="flex items-center justify-between py-5">
            <Wordmark />
            <LanguageToggle />
          </header>
          <main className="flex flex-1 flex-col items-center justify-center pb-10 text-center">
            <TrinityPulse state="idle" className="-my-4 w-80 max-w-[82vw] sm:-my-8 sm:w-[28rem]" />
            <h1 className="font-display relative -mt-4 text-[3.25rem] sm:text-8xl">
              TRINITY <span className="text-primary">ONE</span>
            </h1>
            <p className="font-editorial mt-4 text-2xl text-foreground/90 sm:text-3xl">
              {t("One intelligence. Your entire life.")}
            </p>
            <p className="mt-6 max-w-md text-[0.9375rem] leading-relaxed text-muted-foreground">
              {t(
                "A personal intelligence that learns how you live and work, keeps your priorities in order and acts only with your authorization.",
              )}
            </p>
            <div className="mt-10 grid w-full max-w-xs gap-3">
              {showAccess ? (
                <>
                  <LiveAccess
                    onAuthenticated={async () => {
                      if (!(await connectLive())) throw new Error("authentication_required");
                    }}
                  />
                  <Button variant="ghost" onClick={() => setShowAccess(false)}>
                    {t("Back")}
                  </Button>
                </>
              ) : (
                <>
                  <Button size="lg" onClick={() => setShowAccess(true)}>
                    {t("Activate or sign in")}
                  </Button>
                  <Button
                    size="lg"
                    variant="ghost"
                    onClick={() => {
                      services.analytics.track("onboarding_started");
                      onStep(2);
                    }}
                  >
                    {t("Explore the demonstration")}
                  </Button>
                </>
              )}
            </div>
          </main>
          <footer className="pb-safe">
            <p className="pb-5 text-center text-xs leading-relaxed text-muted-foreground">
              {t(
                "Already purchased? Activate your secure workspace. The optional demonstration uses simulated data.",
              )}
            </p>
          </footer>
        </div>
      </div>
    );
  }

  if (current === 2) {
    return (
      <StepFrame
        step={2}
        title={t("Your account and license")}
        lead={t(
          "One account for every tier and every device. Upgrading later never asks you to start again.",
        )}
        onBack={back}
        onNext={next}
        nextDisabled={!accountReady}
      >
        <AccountStep />
      </StepFrame>
    );
  }

  if (current === 3) {
    return (
      <StepFrame
        step={3}
        title={t("Name your assistant")}
        lead={t("Choose any name. It is used everywhere and you can change it whenever you like.")}
        onBack={back}
        onNext={next}
      >
        <div className="grid gap-2">
          <Label htmlFor="ob-assistant">{t("Assistant name")}</Label>
          <Input
            id="ob-assistant"
            data-enter-next
            value={assistant.name}
            maxLength={24}
            onChange={(e) => services.profile.updateAssistant({ name: e.target.value })}
            placeholder="Trinity"
            className="h-14 text-lg"
          />
        </div>
        <div className="mt-10 flex flex-col items-center text-center">
          <TrinityPulse state="speaking" className="w-44" />
          <p className="font-editorial text-2xl">
            {t("“Hello, {customer}. I'm {name}.”", { customer: customer.name.trim(), name })}
          </p>
        </div>
      </StepFrame>
    );
  }

  if (current === 4) {
    return (
      <StepFrame
        step={4}
        title={t("Choose {name}'s personality", { name })}
        lead={t("This sets the tone of every reply. Fine-tuning is optional.")}
        onBack={back}
        onNext={next}
      >
        <PersonalityPicker />
        <button
          type="button"
          aria-expanded={showTuning}
          onClick={() => setShowTuning((v) => !v)}
          className="mt-6 flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronDown
            className={cn("size-4 transition-transform", showTuning && "rotate-180")}
            aria-hidden
          />
          {t("Fine-tune")}
        </button>
        {showTuning ? (
          <div className="mt-4 grid gap-8">
            <TuningControls />
            <div>
              <p className="mb-3 text-sm font-medium">{t("Notification frequency")}</p>
              <div className="flex flex-wrap gap-2">
                {(["minimal", "balanced", "frequent"] as const).map((f) => (
                  <ChoiceChip
                    key={f}
                    selected={prefs.notifications.frequency === f}
                    onClick={() =>
                      services.profile.updatePreferences({
                        notifications: { ...prefs.notifications, frequency: f },
                      })
                    }
                  >
                    {t(
                      {
                        minimal: "Only what matters",
                        balanced: "Balanced",
                        frequent: "Keep me posted",
                      }[f],
                    )}
                  </ChoiceChip>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
              <div>
                <Label htmlFor="ob-voice">{t("Voice interaction")}</Label>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("Voice is a demonstration in this release. The microphone is never used.")}
                </p>
              </div>
              <Switch
                id="ob-voice"
                checked={assistant.voice.enabled}
                onCheckedChange={(enabled) =>
                  services.profile.updateAssistant({ voice: { ...assistant.voice, enabled } })
                }
              />
            </div>
          </div>
        ) : null}
      </StepFrame>
    );
  }

  if (current === 5) {
    return (
      <StepFrame
        step={5}
        title={t("Choose {name}'s intelligence", { name })}
        lead={t(
          "{name} can think with different AI providers. Each card explains what connecting it requires. You can decide later.",
          { name },
        )}
        onBack={back}
        onNext={next}
        skip={{ label: t("Decide later"), onSkip: next }}
      >
        <ProviderCards showStateTester={false} />
      </StepFrame>
    );
  }

  if (current === 6) {
    return (
      <StepFrame
        step={6}
        title={t("What should {name} help with?", { name })}
        lead={t("Pick as many as you like. This shapes your home screen and first suggestions.")}
        onBack={back}
        onNext={next}
      >
        <ObjectivePicker />
      </StepFrame>
    );
  }

  if (current === 7) {
    return (
      <StepFrame
        step={7}
        title={t("How much may {name} do?", { name })}
        lead={t("Start wherever you are comfortable. You can change this at any time.")}
        onBack={back}
        onNext={next}
      >
        <AutonomyPicker />
      </StepFrame>
    );
  }

  // First requests and the plan note both come from the objectives chosen two steps earlier.
  const fit = personalize(prefs.objectives, tier, (id) => commandById(id)?.feature);
  const personal = fit.commands
    .map((id) => commandById(id)?.label)
    .filter((label): label is string => Boolean(label))
    .slice(0, 4);
  const actions = personal.length ? personal : [...FIRST_ACTIONS];
  const suggestHigher =
    prefs.objectives.length > 0 && tierRank(fit.recommendedTier) > tierRank(tier);
  return (
    <StepFrame
      step={8}
      title={t("{name} is ready, {customer}", { name, customer: customer.name.trim() })}
      lead={t("Choose a first request to see how {name} works, or go straight in.", { name })}
      onBack={back}
      onNext={() => finish()}
      nextLabel={t("Enter TRINITY ONE")}
    >
      <div className="flex flex-col items-center">
        <TrinityPulse state="completed" className="w-48" />
      </div>
      <div className="mt-4 grid gap-2">
        {actions.map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => finish(t(a))}
            className="surface grid min-h-14 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 text-left text-sm font-medium transition-colors hover:border-primary/50"
          >
            {t(a)}
            <ArrowRight className="size-4 text-primary-text" aria-hidden />
          </button>
        ))}
      </div>
      {suggestHigher ? (
        <p className="mt-5 rounded-2xl border border-border p-4 text-sm leading-relaxed text-muted-foreground">
          {t(
            "For what you chose, {recommended} fits best. You are exploring {current}, and you can compare plans at any time under Plans.",
            { recommended: TIER_NAME[fit.recommendedTier], current: TIER_NAME[tier] },
          )}
        </p>
      ) : null}
      <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
        {t("Replies are scripted demonstrations until an AI provider is connected.")}
      </p>
    </StepFrame>
  );
}
