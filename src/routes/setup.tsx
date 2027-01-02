import type { ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/design-system/ui";
import { tierIncludes } from "@/domain/entitlements";
import { setupProgress, setupSteps, type SetupStepId } from "@/domain/setup";
import { useI18n } from "@/i18n";
import { LiveConnectAI } from "@/integrations/LiveConnectAI";
import { TIER_NAME } from "@/licensing/Gate";
import { AreaPicker } from "@/personalization/ForYou";
import { useSetup } from "@/personalization/useSetup";
import { services } from "@/services";
import { useApp, useLive } from "@/store/store";

export const Route = createFileRoute("/setup")({
  head: () => ({ meta: [{ title: "Set up — TRINITY ONE" }] }),
  component: Setup,
});

const TITLE: Record<SetupStepId, string> = {
  name: "Tell Trinity your name",
  life: "Choose what matters to you",
  ai: "Turn on your AI",
  apps: "Connect your apps",
  phone: "Add it to your phone",
};
const STARTER_APPS = ["gcal", "gmail", "gdrive"];

function Apps() {
  const { t } = useI18n();
  const live = useLive();
  const tier = useApp((s) => s.license.tier);
  const integrations = useApp((s) => s.integrations);
  if (live)
    return (
      <>
        <p className="text-sm text-muted-foreground">
          {t("Gmail, Calendar and Drive. Each one asks for your permission first.")}
        </p>
        <Button asChild>
          <Link to="/actions" search={{ view: "apps" }}>
            {t("Connect apps")}
          </Link>
        </Button>
      </>
    );
  return (
    <>
      <ul className="grid gap-2">
        {integrations
          .filter((i) => STARTER_APPS.includes(i.id))
          .map((i) => (
            <li key={i.id} className="flex min-h-12 items-center justify-between gap-3">
              <span className="text-sm font-medium">{i.name}</span>
              {!tierIncludes(tier, i.minTier) ? (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Lock className="size-3.5" aria-hidden /> {TIER_NAME[i.minTier]}
                </span>
              ) : i.state === "connected" ? (
                <span className="flex items-center gap-1.5 text-sm text-success">
                  <Check className="size-4" aria-hidden /> {t("Connected")}
                </span>
              ) : (
                <Button
                  variant="outline"
                  aria-label={t("Connect {name}", { name: i.name })}
                  onClick={() => void services.integrations.connect(i.id)}
                >
                  {t("Connect")}
                </Button>
              )}
            </li>
          ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {t("Demonstration only: no account was authorized and nothing was read.")}
      </p>
      <Link to="/connections" className="text-sm font-medium text-primary-text">
        {t("See all apps")}
      </Link>
    </>
  );
}

function Setup() {
  const { t } = useI18n();
  const live = useLive();
  const input = useSetup();
  const progress = setupProgress(input);

  const body: Record<SetupStepId, ReactNode> = {
    name: (
      <Input
        aria-label={t("Your first name")}
        placeholder={t("Your first name")}
        value={input.name}
        maxLength={40}
        onChange={(e) => services.profile.updateCustomer({ name: e.target.value })}
      />
    ),
    life: <AreaPicker />,
    ai: live ? (
      <>
        <p className="text-sm text-muted-foreground">
          {t("Paste a key from your own AI provider, or skip if AI is already answering.")}
        </p>
        <LiveConnectAI />
      </>
    ) : (
      <>
        <p className="text-sm text-muted-foreground">
          {t("Use the included AI or connect your own.")}
        </p>
        <Button asChild variant="outline">
          <Link to="/connections">{t("Choose your AI")}</Link>
        </Button>
      </>
    ),
    apps: <Apps />,
    phone: (
      <Button asChild variant="outline">
        <Link to="/install">{t("Show me how")}</Link>
      </Button>
    ),
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={t("Set up Trinity")}
        description={t("Do what you like now. The rest can wait.")}
      />
      <p role="status" className="text-sm font-semibold">
        {t("{done} of {total} done", progress)}
      </p>
      <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${(progress.done / progress.total) * 100}%` }}
        />
      </div>
      <ol className="mt-6 grid gap-3">
        {setupSteps(input).map((step, i) => (
          <li
            key={step.id}
            className="surface rise grid gap-3 p-5"
            style={{ animationDelay: `${i * 60}ms` }}
          >
            <h2 className="flex items-center gap-3 text-base font-semibold">
              <span className="medallion size-9 shrink-0 text-sm">
                {step.done ? <Check className="size-4" aria-label={t("Done")} /> : i + 1}
              </span>
              {t(TITLE[step.id])}
            </h2>
            {body[step.id]}
          </li>
        ))}
      </ol>
      <Button asChild className="mt-6 min-h-12 w-full rounded-full">
        <Link to="/">{t("Start using Trinity")}</Link>
      </Button>
      <p className="mt-2 text-center text-xs text-muted-foreground">
        {t("Then tap the orange microphone to talk to it.")}
      </p>
    </div>
  );
}
