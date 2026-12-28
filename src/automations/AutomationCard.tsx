import { useState } from "react";
import { ChevronDown, Copy, FlaskConical, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Pill } from "@/design-system/ui";
import type { Automation } from "@/domain/types";
import { formatRelative, useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { services } from "@/services";
import { openUpgrade } from "@/shell/ui-store";
import { AutomationPreview } from "./AutomationPreview";

function EditAutomation({ automation, onClose }: { automation: Automation; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [name, setName] = useState(automation.name);
  const [prompt, setPrompt] = useState(automation.prompt);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Edit automation")}</DialogTitle>
          <DialogDescription>
            {t("Changing the description rebuilds the steps, permissions and safeguards.")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || !prompt.trim()) return;
            const rebuilt =
              prompt.trim() === automation.prompt
                ? {}
                : services.automation.preview(prompt.trim(), lang);
            services.automation.update(automation.id, { ...rebuilt, name: name.trim() });
            onClose();
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="au-name">{t("Name")}</Label>
            <Input id="au-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="au-prompt">{t("Description")}</Label>
            <Textarea
              id="au-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={4}
              required
            />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button type="submit">{t("Save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AutomationCard({ automation }: { automation: Automation }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState<number | undefined>(undefined);
  const testing = step !== undefined && step < automation.steps.length;

  const toggle = (enabled: boolean) => {
    const result = services.automation.setEnabled(automation.id, enabled);
    if (result.ok) return;
    if (result.error === "paused")
      toast.error(t("Emergency pause is on"), {
        description: t("Resume the assistant before enabling automations."),
      });
    else openUpgrade("routines.advanced");
  };

  const test = async () => {
    setOpen(true);
    setStep(0);
    const result = await services.automation.test(automation.id, setStep);
    if (result.ok)
      toast.success(t("Test finished"), {
        description: t("Every step was simulated. No external service was contacted."),
      });
    else {
      setStep(undefined);
      toast.error(t("Emergency pause is on"), {
        description: t("Tests cannot run while the assistant is paused."),
      });
    }
  };

  return (
    <article className="surface p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold">{automation.name}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{automation.trigger}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {automation.enabled ? t("Enabled") : t("Disabled")}
          </span>
          <Switch
            aria-label={t("Enable {name}", { name: automation.name })}
            checked={automation.enabled}
            onCheckedChange={toggle}
          />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {automation.approvals.length > 0 ? (
          <Pill tone="primary">{t("Includes steps that need approval")}</Pill>
        ) : null}
        {automation.lastTest ? (
          <Pill>{t("Last test {when}", { when: formatRelative(automation.lastTest, lang) })}</Pill>
        ) : (
          <Pill>{t("Never tested")}</Pill>
        )}
      </div>
      <div className="-ml-2 mt-3 flex flex-wrap gap-1">
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <ChevronDown className={cn("transition-transform", open && "rotate-180")} aria-hidden />
          {open ? t("Hide details") : t("Details")}
        </Button>
        <Button size="sm" variant="ghost" onClick={test} disabled={testing}>
          <FlaskConical aria-hidden />
          {testing ? t("Simulating…") : t("Test (simulation)")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
          <Pencil aria-hidden />
          {t("Edit")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            if (services.automation.duplicate(automation.id).ok) toast(t("Automation duplicated"));
          }}
        >
          <Copy aria-hidden />
          {t("Duplicate")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => services.automation.remove(automation.id)}>
          <Trash2 aria-hidden />
          {t("Delete")}
        </Button>
      </div>
      {open ? (
        <div className="mt-4 border-t border-hairline pt-2">
          <p className="py-3 text-sm italic text-muted-foreground">“{automation.prompt}”</p>
          <AutomationPreview
            draft={automation}
            {...(step !== undefined ? { activeStep: step } : {})}
          />
        </div>
      ) : null}
      {editing ? (
        <EditAutomation automation={automation} onClose={() => setEditing(false)} />
      ) : null}
    </article>
  );
}
