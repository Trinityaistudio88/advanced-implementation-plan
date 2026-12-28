import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

/** Notes the owner approves for one automation. A suggestion only pre-fills the box. */
export function LiveLessons({
  workflowId,
  suggestion,
}: {
  workflowId: string;
  suggestion: string;
}) {
  const { t } = useI18n();
  const [lessons, setLessons] = useState<{ id: string; text: string }[]>([]);
  const [text, setText] = useState(suggestion);
  const [notice, setNotice] = useState("");
  const run = useCallback(
    async (path?: string, body?: object) => {
      try {
        setNotice("");
        if (path) await callApi(path, body);
        const found = await callApi(`studio/workflows/${workflowId}/lessons`);
        setLessons(found.lessons ?? []);
        return true;
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "request_failed");
        return false;
      }
    },
    [workflowId],
  );
  useEffect(() => {
    void run();
  }, [run]);
  useEffect(() => setText(suggestion), [suggestion]);

  return (
    <div className="grid gap-2 text-sm" aria-label={t("Lessons")}>
      <strong>{t("Lessons")}</strong>
      <p className="text-muted-foreground">
        {t("Saved notes are added to this automation's AI steps.")}
      </p>
      {lessons.map((l) => (
        <div key={l.id} className="flex items-center gap-2">
          <span className="mr-auto">{l.text}</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void run(`studio/lessons/${l.id}/delete`, {})}
          >
            {t("Delete")}
          </Button>
        </div>
      ))}
      <Input
        aria-label={t("New lesson")}
        value={text}
        maxLength={300}
        onChange={(e) => setText(e.target.value)}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={!text.trim()}
        onClick={() =>
          void run(`studio/workflows/${workflowId}/lessons`, { text }).then(
            (ok) => ok && setText(""),
          )
        }
      >
        {t("Save lesson")}
      </Button>
      {notice && (
        <p role="status" className="text-destructive">
          {notice}
        </p>
      )}
    </div>
  );
}
