import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { callApi } from "./api";
import { LivePlugins } from "./LivePlugins";
import { LiveSkills, type SkillSummary } from "./LiveSkills";

interface Library {
  canWrite: boolean;
  skills?: SkillSummary[];
  runs: { id: string; name: string; status: string; created_at: string }[];
}

/** The skill library and packages on their own page. Inserting into a draft stays in the Studio,
 * where the draft is. */
export function LiveSkillsPage() {
  const { t } = useI18n();
  const [data, setData] = useState<Library | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const refresh = useCallback(async () => setData(await callApi("studio")), []);
  const run = useCallback(
    async (work: () => Promise<unknown>) => {
      setBusy(true);
      setNotice("");
      try {
        await work();
        await refresh();
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "request_failed");
      }
      setBusy(false);
    },
    [refresh],
  );
  useEffect(() => void run(async () => {}), [run]);

  return (
    <div className="grid gap-4">
      {notice && (
        <p role="status" className="text-sm">
          {t("Not done: {code}", { code: notice })}
        </p>
      )}
      {!data ? (
        <p className="text-sm text-muted-foreground">
          {t("Sign in on the Actions screen to see your own skills.")}
        </p>
      ) : (
        <>
          <LiveSkills
            open
            skills={data.skills ?? []}
            runs={data.runs}
            canWrite={data.canWrite}
            busy={busy}
            run={run}
            draft={null}
            onInsert={() => {}}
          />
          <LivePlugins busy={busy} run={run} canWrite={data.canWrite} onChanged={refresh} />
        </>
      )}
    </div>
  );
}
