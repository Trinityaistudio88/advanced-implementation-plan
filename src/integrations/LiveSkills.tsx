import type { VersionRuns } from "@/domain/workflow/skill-metrics";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Definition } from "@/domain/workflow/graph";
import {
  matchesSkill,
  SKILL_LIMITS,
  toBundle,
  type SkillExample,
  type SkillManifest,
} from "@/domain/workflow/skill";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

export interface SkillSummary {
  id: string;
  name: string;
  description: string;
  version: number;
  versions: number[];
  manifest: SkillManifest;
  provenTokens: number | null;
  examples?: SkillExample[];
}

const field = "rounded-md border bg-background p-2 text-sm";

/** The draft open in the Studio editor, when there is one. */
export interface Draft {
  name: string;
  definition: Definition;
  selected: string;
  valid: boolean;
}

interface Proposal {
  definition: Definition;
  changes: { added: string[]; removed: string[]; changed: string[] };
  testsPassed: number;
}

interface Metrics {
  versions: VersionRuns[];
  rollbackTo: number | null;
}

export function LiveSkills({
  skills,
  runs,
  canWrite,
  busy,
  run,
  draft,
  onInsert,
  open = false,
}: {
  open?: boolean;
  skills: SkillSummary[];
  runs: { id: string; name: string; status: string; created_at: string }[];
  canWrite: boolean;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  draft: Draft | null;
  onInsert: (next: Definition) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [skillId, setSkillId] = useState("");
  const [version, setVersion] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [runId, setRunId] = useState("");
  const [example, setExample] = useState({ name: "", input: "{}", contains: "" });
  const found = skills.filter((s) => matchesSkill(s, query));
  const skill = found.find((s) => s.id === skillId);
  const proven = runs.filter((r) => r.status === "completed");
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [goal, setGoal] = useState("");
  const off = busy || !canWrite;

  const pick = (id: string, list = skills) => {
    setMetrics(null);
    setProposal(null);
    setSkillId(id);
    setVersion(list.find((s) => s.id === id)?.version ?? 0);
  };
  const save = (source: object) =>
    void run(async () => {
      const saved = await callApi("studio/skills", source);
      setSkillId(saved.id);
      setVersion(saved.version);
      setName("");
      setDescription("");
      setQuery("");
    });
  const exportFile = () =>
    void run(async () => {
      const found = await callApi(`studio/skills/${skill!.id}/versions`);
      const chosen = found.versions.find((v: { version: number }) => v.version === version);
      const bundle = toBundle(
        found.skill.name,
        found.skill.description,
        chosen.definition,
        chosen.examples,
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }),
      );
      link.download = "skill.json";
      link.click();
      URL.revokeObjectURL(link.href);
    });
  const saveExamples = (examples: SkillExample[]) =>
    void run(async () => {
      const saved = await callApi(`studio/skills/${skill!.id}/versions`, { examples });
      setVersion(saved.version);
      setExample({ name: "", input: "{}", contains: "" });
    });
  const addExample = () => {
    let input: unknown;
    try {
      input = JSON.parse(example.input);
    } catch {
      void run(async () => {
        throw new Error("invalid_examples");
      });
      return;
    }
    saveExamples([
      ...(skill!.examples ?? []),
      { name: example.name, input, ...(example.contains ? { contains: example.contains } : {}) },
    ]);
  };
  const importFile = (file: File) =>
    void run(async () => {
      if (file.size > 64_000) throw new Error("invalid_skill_file");
      let bundle: unknown;
      try {
        bundle = JSON.parse(await file.text());
      } catch {
        throw new Error("invalid_skill_file");
      }
      const saved = await callApi("studio/skills", { bundle });
      setSkillId(saved.id);
      setVersion(saved.version);
      setQuery("");
    });

  return (
    <details className="rounded-md border p-3 text-sm" open={open}>
      <summary className="cursor-pointer font-medium">{t("Reusable skill library")}</summary>
      <p className="mt-2 text-muted-foreground">
        {t("Skills copy a pinned version into your draft. Nothing runs until you publish.")}
      </p>

      <div className="mt-3 grid gap-2">
        <input
          className={field}
          aria-label={t("Skill name")}
          placeholder={t("Skill name")}
          maxLength={SKILL_LIMITS.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <textarea
          className={field}
          aria-label={t("Skill description")}
          placeholder={t("Skill description")}
          maxLength={SKILL_LIMITS.description}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <select
            className={field}
            aria-label={t("Successful run to save")}
            value={runId}
            onChange={(e) => setRunId(e.target.value)}
          >
            <option value="">{t("Successful run to save")}</option>
            {proven.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · {new Date(r.created_at).toLocaleString()}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="outline"
            disabled={off || !name.trim() || !proven.some((r) => r.id === runId)}
            onClick={() => save({ name, description, runId })}
          >
            {t("Save run as skill")}
          </Button>
          {draft && (
            <Button
              size="sm"
              variant="outline"
              disabled={off || !name.trim() || !draft.valid}
              onClick={() => save({ name, description, definition: draft.definition })}
            >
              {t("Save draft as skill")}
            </Button>
          )}
        </div>
        <label className="grid gap-1">
          {t("Import skill file")}
          <input
            type="file"
            accept="application/json,.json"
            disabled={off}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) importFile(file);
            }}
          />
        </label>
      </div>

      <div className="mt-4 grid gap-2">
        <input
          className={field}
          type="search"
          aria-label={t("Search skills")}
          placeholder={t("Search skills")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <select
            className={field}
            aria-label={t("Select skill")}
            value={skill?.id ?? ""}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">{t("Select skill")}</option>
            {found.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {skill && (
            <select
              className={field}
              aria-label={t("Skill version")}
              value={version}
              onChange={(e) => setVersion(Number(e.target.value))}
            >
              {skill.versions.map((v) => (
                <option key={v} value={v}>
                  v{v}
                </option>
              ))}
            </select>
          )}
        </div>

        {skill && (
          <>
            {skill.description && <p>{skill.description}</p>}
            {/* What the owner is about to reuse, especially when it came from a file. */}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-muted-foreground">
              <dt>{t("Latest version")}</dt>
              <dd>
                v{skill.version} · {skill.manifest.steps} {t("steps")}
              </dd>
              <dt>{t("Tools")}</dt>
              <dd>{skill.manifest.tools.join(", ") || "—"}</dd>
              <dt>{t("Base risk level")}</dt>
              <dd>{skill.manifest.risk}</dd>
              <dt>{t("Model steps")}</dt>
              <dd>
                {skill.manifest.modelSteps}
                {skill.manifest.tokenLimit ? ` · ≤ ${skill.manifest.tokenLimit} tokens` : ""}
                {skill.provenTokens !== null
                  ? ` · ${t("Tokens in the saved run")}: ${skill.provenTokens}`
                  : ""}
              </dd>
              <dt>{t("Inputs")}</dt>
              <dd>{skill.manifest.inputs.join(", ") || "—"}</dd>
              <dt>{t("Outputs")}</dt>
              <dd>{skill.manifest.outputs.map((o) => o.step).join(", ")}</dd>
            </dl>
            {skill.manifest.actions.length > 0 && (
              <ul className="grid gap-1">
                {skill.manifest.actions.map((a) => (
                  <li key={a.step} className="break-all font-mono text-xs">
                    {a.step}: {a.tool} {JSON.stringify(a.input)}
                  </li>
                ))}
              </ul>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(async () => setMetrics(await callApi(`studio/skills/${skill.id}/metrics`)))
              }
            >
              {t("Show results by version")}
            </Button>
            {metrics && (
              <ul>
                {metrics.versions.length === 0 && <li>{t("No automation has run this yet.")}</li>}
                {metrics.versions.map((m) => (
                  <li key={m.version}>
                    v{m.version}: {m.completed} {t("completed")} · {m.failed} {t("failed")}
                    {m.seconds !== null && ` · ${m.seconds} s`}
                    {m.tokens !== null && ` · ${m.tokens} tokens`}
                  </li>
                ))}
                {metrics.rollbackTo && (
                  <li>
                    {t("Version {n} worked better. Select it to go back.", {
                      n: metrics.rollbackTo,
                    })}
                  </li>
                )}
              </ul>
            )}
            <div className="grid gap-2">
              <input
                className={field}
                aria-label={t("What should be better?")}
                placeholder={t("What should be better?")}
                maxLength={500}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={off}
                onClick={() =>
                  void run(async () => {
                    setProposal(null);
                    setProposal(await callApi(`studio/skills/${skill.id}/improve`, { goal }));
                  })
                }
              >
                {t("Suggest an improvement")}
              </Button>
              {proposal && (
                <div className="grid gap-1 rounded-md border p-2">
                  <p>
                    +{proposal.changes.added.join(", ") || "0"} · −
                    {proposal.changes.removed.join(", ") || "0"} · ~
                    {proposal.changes.changed.join(", ") || "0"}
                  </p>
                  <p>{t("Saved examples passed: {n}", { n: proposal.testsPassed })}</p>
                  {proposal.definition.nodes.map((n) => (
                    <p key={n.id} className="break-all font-mono text-xs">
                      {n.id} ({n.type}): {JSON.stringify(n.config)}
                    </p>
                  ))}
                  <Button
                    size="sm"
                    disabled={off}
                    onClick={() =>
                      void run(async () => {
                        const saved = await callApi(`studio/skills/${skill.id}/versions`, {
                          definition: proposal.definition,
                        });
                        setVersion(saved.version);
                        setProposal(null);
                      })
                    }
                  >
                    {t("Save new skill version")}
                  </Button>
                </div>
              )}
            </div>
            <fieldset className="grid gap-2 rounded-md border p-2">
              <legend>{t("Tested examples")}</legend>
              <p className="text-muted-foreground">
                {t("A new version is saved only if every example still passes a dry run.")}
              </p>
              <ul className="grid gap-1">
                {(skill.examples ?? []).map((e) => (
                  <li key={e.name} className="flex flex-wrap items-center gap-2">
                    <span className="break-all">
                      {e.name}: {JSON.stringify(e.input)}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={off}
                      aria-label={`${t("Remove example")}: ${e.name}`}
                      onClick={() => saveExamples(skill.examples!.filter((x) => x.name !== e.name))}
                    >
                      ×
                    </Button>
                  </li>
                ))}
              </ul>
              <input
                className={field}
                aria-label={t("Example name")}
                placeholder={t("Example name")}
                maxLength={SKILL_LIMITS.name}
                value={example.name}
                onChange={(e) => setExample({ ...example, name: e.target.value })}
              />
              <textarea
                className={`${field} font-mono`}
                aria-label={t("Example input (JSON)")}
                value={example.input}
                onChange={(e) => setExample({ ...example, input: e.target.value })}
              />
              <input
                className={field}
                aria-label={t("Result must contain")}
                placeholder={t("Result must contain")}
                maxLength={SKILL_LIMITS.expect}
                value={example.contains}
                onChange={(e) => setExample({ ...example, contains: e.target.value })}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={off || !example.name.trim()}
                onClick={addExample}
              >
                {t("Add tested example")}
              </Button>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              {draft && (
                <Button
                  size="sm"
                  disabled={off}
                  onClick={() =>
                    void run(async () => {
                      const compiled = await callApi(`studio/skills/${skill.id}/compile`, {
                        version,
                        definition: draft.definition,
                        ...(draft.definition.nodes.some((n) => n.id === draft.selected)
                          ? { after: draft.selected }
                          : {}),
                      });
                      onInsert(compiled.definition);
                    })
                  }
                >
                  {t("Insert pinned skill")}
                </Button>
              )}
              {draft && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={off || !draft.valid}
                  onClick={() =>
                    void run(async () => {
                      const updated = await callApi(`studio/skills/${skill.id}/versions`, {
                        definition: draft.definition,
                      });
                      setVersion(updated.version);
                    })
                  }
                >
                  {t("Save new skill version")}
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={busy} onClick={exportFile}>
                {t("Export skill file")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={off}
                onClick={() =>
                  void run(async () => {
                    await callApi(`studio/skills/${skill.id}/archive`, {});
                    setSkillId("");
                  })
                }
              >
                {t("Archive skill")}
              </Button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
