import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { morningBriefing, repairPullRequest } from "@/domain/workflow/playbooks";
import type { Definition } from "@/domain/workflow/graph";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

interface Connection {
  id: string;
  kind: string;
  name: string;
}
const select = "rounded-md border bg-background p-2 text-sm";

/** Builds a draft from the owner's connections. Nothing is saved until they save it. */
export function LivePlaybooks({
  onDraft,
}: {
  onDraft: (name: string, definition: Definition) => void;
}) {
  const { t } = useI18n();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [googleId, setGoogle] = useState("");
  const [githubId, setGithub] = useState("");
  const [owner, setOwner] = useState("");
  const [repo, setRepo] = useState("");
  const [path, setPath] = useState("");
  const [problem, setProblem] = useState("");
  const [at, setAt] = useState("07:00");
  useEffect(() => {
    callApi("actions").then(
      (r) => setConnections(r.connections ?? []),
      () => setConnections([]),
    );
  }, []);
  const of = (kind: string) => connections.filter((c) => c.kind === kind);
  const picker = (kind: string, label: string, value: string, set: (v: string) => void) => (
    <select
      className={select}
      aria-label={label}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">{label}</option>
      {of(kind).map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
  const field = (label: string, value: string, set: (v: string) => void) => (
    <Input
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(e) => set(e.target.value)}
    />
  );
  const paths = [
    ...new Set(
      path
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean),
    ),
  ];
  const repository = githubId && owner.trim() && repo.trim();
  return (
    <details className="rounded-md border p-3 text-sm">
      <summary className="cursor-pointer font-medium">{t("Ready-made automations")}</summary>
      <div className="mt-2 grid gap-2">
        {!connections.length && <p>{t("Connect an app under Actions first.")}</p>}
        {picker("google", t("Google connection"), googleId, setGoogle)}
        {picker("github", t("GitHub connection"), githubId, setGithub)}
        {field(t("Repository owner"), owner, setOwner)}
        {field(t("Repository name"), repo, setRepo)}
        <label className="grid gap-1">
          {t("Briefing time")}
          <Input type="time" value={at} onChange={(e) => setAt(e.target.value)} />
        </label>
        <Button
          size="sm"
          variant="outline"
          disabled={!googleId || !at}
          onClick={() =>
            onDraft(
              t("Morning briefing"),
              morningBriefing({
                googleId,
                at,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                ...(repository
                  ? { github: { connectionId: githubId, owner: owner.trim(), repo: repo.trim() } }
                  : {}),
              }),
            )
          }
        >
          {t("Draft morning briefing")}
        </Button>
        {field(t("Files to fix (up to 3, separated by commas)"), path, setPath)}
        {field(t("Problem to fix"), problem, setProblem)}
        <Button
          size="sm"
          variant="outline"
          disabled={!repository || !paths.length || paths.length > 3 || !problem.trim()}
          onClick={() =>
            onDraft(
              t("Fix with a pull request"),
              repairPullRequest({
                connectionId: githubId,
                owner: owner.trim(),
                repo: repo.trim(),
                paths,
                problem: problem.trim(),
              }),
            )
          }
        >
          {t("Draft pull request fix")}
        </Button>
      </div>
    </details>
  );
}
