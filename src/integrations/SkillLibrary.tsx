import { useCallback, useEffect, useState } from "react";
import { tierIncludes } from "@/domain/entitlements";
import { toSkillFile, type SkillFile } from "@/domain/skills/format";
import { SKILL_LIBRARY } from "@/domain/skills/library";
import { SKILLS_PER_ANSWER } from "@/domain/skills/select";
import type { Tier } from "@/domain/types";
import { useI18n } from "@/i18n";
import { TIER_NAME } from "@/licensing/Gate";
import { useApp } from "@/store/store";
import { callApi } from "./api";

interface Own {
  tier: Tier;
  limit: number;
  skills: SkillFile[];
}

const EXAMPLE =
  "---\nname: my-skill\ndescription: When to use it\n---\n\nWhat to do, step by step.\n";

/** The plan's ready-made skills, visible to everyone, plus the owner's own when signed in. */
export function SkillLibrary() {
  const { t, tx } = useI18n();
  const demoTier = useApp((s) => s.license.tier);
  const [own, setOwn] = useState<Own | null>(null);
  const [file, setFile] = useState("");
  const [notice, setNotice] = useState("");
  const tier = own?.tier ?? demoTier;

  const refresh = useCallback(async () => {
    // Signed out or in the demonstration there is no server list, which is not an error.
    setOwn(await callApi("intelligence/skills").catch(() => null));
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const send = async (path: string, data: object) => {
    setNotice("");
    try {
      await callApi(path, data);
      setFile("");
      await refresh();
    } catch (e) {
      setNotice(t("Not done: {code}", { code: e instanceof Error ? e.message : "request_failed" }));
    }
  };

  return (
    <section className="mb-8 grid gap-3" aria-label={t("Skill library")}>
      <h2 className="text-lg font-semibold">{t("Skill library")}</h2>
      <p className="text-sm text-muted-foreground">
        {t("Type /name in the chat to use a skill. Skills also join in when your request matches.")}{" "}
        {t("Your plan uses up to {n} per answer.", { n: SKILLS_PER_ANSWER[tier] })}
      </p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {SKILL_LIBRARY.map((s) => {
          const open = tierIncludes(tier, s.tier);
          return (
            <li key={s.name} className="grid content-start gap-1 rounded-xl border p-4">
              <strong>{tx(s.title)}</strong>
              <span className="text-xs text-muted-foreground">
                {open ? `/${s.name}` : t("Needs {tier}", { tier: TIER_NAME[s.tier] })}
              </span>
              <span className="text-sm">{tx(s.description)}</span>
              {open && (
                <details className="text-sm">
                  <summary className="cursor-pointer py-2">{t("See the steps")}</summary>
                  <pre className="max-w-full whitespace-pre-wrap text-xs">
                    {toSkillFile({
                      name: s.name,
                      description: s.description.en,
                      instructions: s.instructions,
                    })}
                  </pre>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      {own && (
        <div className="grid gap-2 rounded-xl border p-4">
          <h3 className="font-semibold">
            {t("Your own skills ({used} of {limit})", {
              used: own.skills.length,
              limit: own.limit,
            })}
          </h3>
          {own.skills.map((s) => (
            <div key={s.name} className="flex items-center justify-between gap-2 text-sm">
              <span>/{s.name}</span>
              <button
                type="button"
                className="min-h-11 rounded-lg border px-3"
                onClick={() => void send("intelligence/skills/delete", { name: s.name })}
              >
                {t("Delete")}
              </button>
            </div>
          ))}
          <label className="grid gap-1 text-sm">
            {t("Paste a SKILL.md file")}
            <textarea
              className="min-h-32 rounded-lg border bg-background p-2 font-mono text-xs"
              value={file}
              placeholder={EXAMPLE}
              onChange={(e) => setFile(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="min-h-11 rounded-lg border px-3 text-sm"
            disabled={!file.trim()}
            onClick={() => void send("intelligence/skills", { file })}
          >
            {t("Add skill")}
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
    </section>
  );
}
