import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

/** Shown only when signed in: the text is stored on the server and sent with each question. */
export function AboutMe() {
  const { t } = useI18n();
  const [content, setContent] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    callApi("intelligence/profile").then(
      (r) => setContent(r.content),
      () => setContent(null),
    );
  }, []);
  if (content === null) return null;
  return (
    <section className="mb-8 grid gap-2 rounded-xl border p-4" aria-label={t("About you")}>
      <h2 className="text-lg font-semibold">{t("About you")}</h2>
      <label className="grid gap-1 text-sm">
        {t(
          "What you do, who you serve, what you sell and your goals. It is sent with each question.",
        )}
        <textarea
          className="min-h-32 rounded-lg border bg-background p-2"
          maxLength={2000}
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
      </label>
      <Button
        onClick={() =>
          callApi("intelligence/profile", { content }).then(
            () => setNotice(t("Saved.")),
            (e: Error) => setNotice(t("Not done: {code}", { code: e.message })),
          )
        }
      >
        {t("Save")}
      </Button>
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
    </section>
  );
}
