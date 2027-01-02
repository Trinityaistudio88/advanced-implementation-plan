import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { ActionTimeline } from "@/actions/ActionTimeline";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DemoTag, Pill } from "@/design-system/ui";
import { isFinal } from "@/domain/actions";
import { requiresApproval } from "@/domain/approvals";
import { commandById } from "@/domain/commands";
import { hasFeature } from "@/domain/entitlements";
import { useI18n } from "@/i18n";
import { UpgradeHint } from "@/licensing/Gate";
import { services } from "@/services";
import type { CommandDestination } from "@/services/contracts";
import { closeCommand, restoreFocus, useUi } from "@/shell/ui-store";
import { useApp, useLive } from "@/store/store";

/**
 * The one place a smart command is previewed, approved and followed.
 * Nothing runs before the customer has seen what it will do.
 */
export function CommandPreview() {
  const { t, tx } = useI18n();
  const navigate = useNavigate();
  const id = useUi((s) => s.command);
  const command = id ? commandById(id) : undefined;
  const live = useLive();
  const tier = useApp((s) => s.license.tier);
  const autonomy = useApp((s) => s.preferences.autonomy);
  const always = useApp((s) => s.assistant.calibration.neverWithoutAsking);
  const actions = useApp((s) => s.actions);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [destination, setDestination] = useState<CommandDestination | null>(null);

  useEffect(() => {
    setStartedAt(null);
    setBusy(false);
    setDestination(null);
  }, [id]);

  const action =
    startedAt !== null && id
      ? actions.find((a) => a.commandId === id && new Date(a.createdAt).getTime() >= startedAt)
      : undefined;
  const locked = Boolean(command?.feature && !hasFeature(tier, command.feature));
  const needsApproval = command
    ? command.mode === "run" && requiresApproval(command.kind, autonomy, always)
    : false;

  const go = (to: CommandDestination) => {
    closeCommand();
    if (to === "approvals" || to === "builder")
      void navigate({ to: "/actions", search: { tab: to } });
    else if (to === "brain") void navigate({ to: "/brain" });
    else if (to === "connections") void navigate({ to: "/connections" });
    else if (to === "today") void navigate({ to: "/today" });
    else
      void navigate({
        to: action && action.scope !== "personal" ? "/workspace/business" : "/workspace/personal",
      });
  };

  const run = async () => {
    if (!command) return;
    setBusy(true);
    setStartedAt(Date.now() - 50);
    const result = await services.commands.run(command.id, { approved: true });
    setBusy(false);
    if (!result.ok) {
      setStartedAt(null);
      if (result.error === "paused")
        toast.error(t("Emergency pause is on"), { description: t("Resume the assistant first.") });
      return;
    }
    if (result.value.action === null && result.value.open) go(result.value.open);
    else setDestination(result.value.open ?? null);
  };

  // The server runs no command handlers, so a signed-in request goes to the assistant instead.
  const ask = () => {
    if (!command) return;
    closeCommand();
    void navigate({ to: "/", search: { ask: t(command.label) } });
  };

  const retry = async () => {
    if (!action) return;
    setBusy(true);
    const result = await services.execution.retry(action.id);
    setBusy(false);
    if (!result.ok && result.error === "retry_limit")
      toast.error(t("Retry limit reached"), { description: t("Change it under System health.") });
  };

  return (
    <Dialog
      open={Boolean(command)}
      onOpenChange={(open) => {
        if (!open) closeCommand();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(e) => {
          if (restoreFocus("command")) e.preventDefault();
        }}
      >
        {command ? (
          <>
            <DialogHeader>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {live ? null : <DemoTag />}
                <Pill>{t(command.category)}</Pill>
              </div>
              <DialogTitle className="font-display text-2xl">{t(command.label)}</DialogTitle>
              <DialogDescription>{t(command.preview)}</DialogDescription>
            </DialogHeader>

            {locked && command.feature ? (
              <UpgradeHint feature={command.feature} />
            ) : live ? (
              <div className="grid gap-4">
                <p className="text-sm text-muted-foreground">
                  {t("Trinity answers this in your chat. Nothing is changed without you.")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={ask}>{t("Ask in chat")}</Button>
                  <Button variant="ghost" onClick={closeCommand}>
                    {t("Close")}
                  </Button>
                </div>
              </div>
            ) : action ? (
              <div className="grid gap-4">
                <ActionTimeline action={action} />
                {action.evidence ? (
                  <div
                    role="status"
                    className="rounded-2xl border border-success/40 bg-success/8 p-4"
                  >
                    <p className="text-sm font-medium">{tx(action.evidence)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t(
                        "Demonstration: this happened inside this app only. Nothing was sent or changed anywhere else.",
                      )}
                    </p>
                  </div>
                ) : null}
                {action.error && action.status === "failed" ? (
                  <div
                    role="alert"
                    className="rounded-2xl border border-destructive/40 bg-destructive/8 p-4"
                  >
                    <p className="text-sm font-medium">{tx(action.error)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("Nothing was changed. You can try again or close this.")}
                    </p>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {action.status === "completed_verified" && destination ? (
                    <Button onClick={() => go(destination)}>{t("View the result")}</Button>
                  ) : null}
                  {action.status === "failed" || action.status === "paused" ? (
                    <Button onClick={() => void retry()} disabled={busy}>
                      {t("Try again")}
                    </Button>
                  ) : null}
                  <Button
                    variant={isFinal(action.status) ? "secondary" : "ghost"}
                    onClick={closeCommand}
                    disabled={busy && !isFinal(action.status)}
                  >
                    {isFinal(action.status) || action.status === "failed" ? t("Done") : t("Close")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid gap-5">
                <dl className="grid gap-3 text-sm">
                  <div className="grid gap-1">
                    <dt className="text-xs text-muted-foreground">{t("Handled by")}</dt>
                    <dd>{t(command.capability)}</dd>
                  </div>
                  <div className="grid gap-1">
                    <dt className="text-xs text-muted-foreground">{t("Permissions it uses")}</dt>
                    <dd>
                      {command.permissions.length
                        ? command.permissions.map((p) => t(p)).join(" · ")
                        : t("No extra permissions")}
                    </dd>
                  </div>
                  <div className="grid gap-1">
                    <dt className="text-xs text-muted-foreground">{t("Approval")}</dt>
                    <dd className="flex items-start gap-2">
                      <ShieldCheck
                        className="mt-0.5 size-4 shrink-0 text-primary-text"
                        aria-hidden
                      />
                      {command.mode === "open"
                        ? t("Nothing is executed. This only opens a screen.")
                        : needsApproval
                          ? t("Needs your approval. Pressing the button below is your approval.")
                          : t("Allowed by your autonomy setting. You can still cancel.")}
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void run()} disabled={busy}>
                    {command.mode === "open"
                      ? t("Open")
                      : needsApproval
                        ? t("Approve and run")
                        : t("Run")}
                  </Button>
                  <Button variant="ghost" onClick={closeCommand}>
                    {t("Cancel")}
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
