import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_INBOX,
  EMAIL_AFTER_HOURS,
  parseInbox,
  type InboxPreferences,
} from "@/domain/quiet-hours";
import { useI18n } from "@/i18n";

export function LiveInboxPreferences({
  saved,
  emailAvailable,
  busy = false,
  onSave,
}: {
  emailAvailable?: boolean | undefined;
  busy?: boolean;
  saved: InboxPreferences;
  onSave: (next: InboxPreferences) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(saved);
  const key = JSON.stringify(saved);
  // The inbox polls, so only a real change on the server replaces what is being typed.
  useEffect(() => {
    const stored = JSON.parse(key) as InboxPreferences;
    setDraft(
      key === JSON.stringify(DEFAULT_INBOX)
        ? { ...stored, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
        : stored,
    );
  }, [key]);
  const field = (name: "quietStart" | "quietEnd" | "digestAt", label: string) => (
    <label className="grid gap-1">
      {label}
      <Input
        type="time"
        value={draft[name] ?? ""}
        onChange={(e) => setDraft({ ...draft, [name]: e.target.value || null })}
      />
    </label>
  );
  return (
    <div className="grid gap-2 text-sm">
      <strong>{t("Quiet hours and daily digest")}</strong>
      <div className="flex flex-wrap gap-2">
        {field("quietStart", t("Quiet from"))}
        {field("quietEnd", t("Quiet until"))}
        {field("digestAt", t("Daily digest at"))}
      </div>
      {emailAvailable && (
        <label className="grid gap-1">
          {t("Email me about unread notices")}
          <select
            className="rounded-md border bg-background p-2"
            value={draft.emailAfterHours ?? 0}
            onChange={(e) => setDraft({ ...draft, emailAfterHours: Number(e.target.value) })}
          >
            {EMAIL_AFTER_HOURS.map((h) => (
              <option key={h} value={h}>
                {h ? t("After {n} hours", { n: h }) : t("Never")}
              </option>
            ))}
          </select>
        </label>
      )}
      <span className="text-muted-foreground">{draft.timezone}</span>
      <Button
        size="sm"
        variant="outline"
        disabled={busy || !parseInbox(draft)}
        onClick={() => onSave(draft)}
      >
        {t("Save preferences")}
      </Button>
    </div>
  );
}
