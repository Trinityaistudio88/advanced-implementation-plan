import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

/** Yes or no for an approval, a typed reply for a question. Used wherever a run waits. */
export function LiveDecision({
  question,
  disabled,
  onDecide,
}: {
  question: boolean;
  disabled?: boolean;
  onDecide: (verb: "approve" | "reject" | "answer", text?: string) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  return (
    <div className="flex flex-wrap items-start gap-2">
      {question && (
        <textarea
          className="w-full rounded-md border bg-background p-2 text-sm"
          aria-label={t("Your answer")}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <Button
        size="sm"
        disabled={disabled || (question && !text.trim())}
        onClick={() => (question ? onDecide("answer", text) : onDecide("approve"))}
      >
        {question ? t("Send answer") : t("Approve")}
      </Button>
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => onDecide("reject")}>
        {t("Reject")}
      </Button>
    </div>
  );
}
