import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n";
import { callApi } from "./api";
import { LiveComposerTools } from "./LiveComposerTools";

type Mission = {
  id: string;
  objective: string;
  status: string;
  pause_reason: string | null;
  explanation: string;
  tasks: number;
  done: number;
};
type Agent = { id: string; name: string; category: string; duty: string };
type Overview = {
  missions: Mission[];
  specialists: Agent[];
  customAgents: { id: string; name: string }[];
  teams: { id: string; name: string }[];
  quota: { used: number; limit: number };
  limits: { customAgents: number; teams: number; specialists: number };
};
type Detail = {
  mission: {
    verification: {
      outcome: string;
      findings: { issue: string }[];
      scores?: Record<string, number>;
    } | null;
  };
  messages: { kind: string; sender: string; recipient: string; body: string }[];
  tasks: { key: string; agent_name: string; status: string; depends_on: string[] }[];
  artifacts: { id: string; version: number }[];
  usage: { calls: number; input: number; output: number };
};

const LABELS: Record<string, string> = {
  awaiting_clarification: "Needs clarification",
  awaiting_approval: "Awaiting approval",
  queued: "Queued",
  running: "Working",
  verifying: "Verifying",
  correcting: "Correcting",
  paused: "Paused",
  completed: "Completed",
  partially_completed: "Finished with open issues",
  failed: "Failed",
  cancelled: "Cancelled",
  expired: "Expired",
  needs_review: "Outcome unknown, needs your decision",
  budget_exhausted: "Call budget used up",
  capacity_unavailable: "Daily capacity unavailable",
  customer: "Paused by you",
  passed: "Verified",
  passed_with_limitations: "Verified with limitations",
  correction_required: "Unresolved issues",
  requires_human_review: "Needs your review",
  unable_to_verify: "Could not be verified",
  completeness: "Completeness",
  accuracy: "Calculations",
  sourcing: "Sources",
  honesty: "No false claims",
  review: "Independent review",
  correction_request: "Correction requested",
};
const ACTIVE = ["queued", "running", "verifying", "correcting"];
const FINISHED = ["completed", "partially_completed", "failed", "cancelled", "expired"];

export function LiveWorkforce() {
  const { t } = useI18n();
  const label = (key: string) => (LABELS[key] ? t(LABELS[key]) : key);
  const [data, setData] = useState<Overview | null>(null);
  const [open, setOpen] = useState<{ id: string; detail: Detail } | null>(null);
  const [objective, setObjective] = useState("");
  const [assist, setAssist] = useState(false);
  const [attached, setAttached] = useState<{ name: string; text: string } | null>(null);
  const [teamId, setTeamId] = useState("");
  const [detailText, setDetailText] = useState("");
  const [notice, setNotice] = useState("");
  const [agentName, setAgentName] = useState("");
  const [agentBase, setAgentBase] = useState("");
  const [agentStyle, setAgentStyle] = useState("");
  const [teamName, setTeamName] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState("");
  const [stats, setStats] = useState<
    { agent_id: string; name: string; tasks: number; verified: number }[] | null
  >(null);

  const openId = open?.id;
  const refresh = useCallback(async () => {
    setData(await callApi("workforce"));
    if (openId) setOpen({ id: openId, detail: await callApi("workforce/missions/" + openId) });
  }, [openId]);

  const run = useCallback(
    async (work: () => Promise<unknown>) => {
      setBusy(true);
      setNotice("");
      try {
        await work();
        await refresh();
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "request_failed");
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  useEffect(() => {
    void run(async () => {});
  }, [run]);
  // Poll only while something is actually executing. State lives on the server.
  const active = data?.missions.some((m) => ACTIVE.includes(m.status)) ?? false;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void refresh().catch(() => {}), 4000);
    return () => clearInterval(timer);
  }, [active, refresh]);

  if (!data)
    return (
      <p role="status" className="text-sm">
        {notice || t("Loading workforce…")}
      </p>
    );

  const command = (id: string, action: string, body: object = {}) =>
    run(() => callApi(`workforce/missions/${id}/${action}`, body));
  const agents = [
    ...data.customAgents,
    ...data.specialists.filter((a) => a.category !== "governance"),
  ];

  return (
    <div className="grid gap-4 border-t pt-4">
      <div>
        <h3 className="font-semibold">{t("Specialist workforce")}</h3>
        <p className="text-xs text-muted-foreground">
          {t("Model calls used today: {used} of {limit}", data.quota)}
        </p>
      </div>
      <Textarea
        value={objective}
        onChange={(e) => setObjective(e.target.value)}
        aria-label={t("Objective")}
        placeholder={t("Describe the outcome you want")}
        maxLength={4000}
      />
      <LiveComposerTools
        busy={busy}
        document={attached}
        onDocument={setAttached}
        onTranscript={(said) => setObjective((v) => `${v} ${said}`.trim().slice(0, 4000))}
      />
      {!teamId && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={assist} onChange={(e) => setAssist(e.target.checked)} />
          {t("Let AI choose the specialists (uses one model call)")}
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {data.teams.length > 0 && (
          <select
            className="rounded-md border bg-background p-2 text-sm"
            aria-label={t("Team")}
            value={teamId}
            onChange={(e) => setTeamId(e.target.value)}
          >
            <option value="">{t("Choose specialists for me")}</option>
            {data.teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        )}
        <Button
          disabled={busy || !objective.trim()}
          onClick={() =>
            void run(async () => {
              const result = await callApi("workforce/missions", {
                requestId: crypto.randomUUID(),
                objective,
                ...(teamId ? { teamId } : assist ? { assist: true } : {}),
                ...(attached ? { documentText: attached.text } : {}),
              });
              if (result.code === "direct")
                setNotice(t("This is a simple question. Ask it in the assistant above."));
              else {
                setObjective("");
                setAttached(null);
              }
            })
          }
        >
          {t("Propose a plan")}
        </Button>
      </div>
      {notice && <p role="alert">{notice}</p>}

      <ul className="grid gap-3">
        {data.missions.map((m) => (
          <li key={m.id} className="rounded-lg border p-3">
            <p className="font-medium">{m.objective}</p>
            <p className="text-sm text-muted-foreground">
              {label(m.status)}
              {m.pause_reason ? ` · ${label(m.pause_reason)}` : ""}
              {m.tasks ? ` · ${m.done}/${m.tasks}` : ""}
            </p>
            <p className="text-xs text-muted-foreground">{m.explanation}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void run(async () =>
                    setOpen(
                      openId === m.id
                        ? null
                        : { id: m.id, detail: await callApi("workforce/missions/" + m.id) },
                    ),
                  )
                }
              >
                {openId === m.id ? t("Hide details") : t("Details")}
              </Button>
              {m.status === "awaiting_approval" && (
                <Button size="sm" disabled={busy} onClick={() => void command(m.id, "approve")}>
                  {t("Approve and start")}
                </Button>
              )}
              {ACTIVE.includes(m.status) && (
                <Button size="sm" variant="outline" onClick={() => void command(m.id, "pause")}>
                  {t("Pause")}
                </Button>
              )}
              {m.status === "paused" && (
                <Button
                  size="sm"
                  onClick={() => {
                    const repeat = m.pause_reason === "needs_review";
                    if (
                      repeat &&
                      !window.confirm(t("Retrying may charge for the same step twice. Continue?"))
                    )
                      return;
                    void command(m.id, "resume", {
                      ...(repeat ? { acceptRepeatCharge: true } : {}),
                      ...(m.pause_reason === "budget_exhausted" ? { extraCalls: 3 } : {}),
                    });
                  }}
                >
                  {m.pause_reason === "budget_exhausted" ? t("Allow 3 more calls") : t("Resume")}
                </Button>
              )}
              {!FINISHED.includes(m.status) && (
                <Button size="sm" variant="outline" onClick={() => void command(m.id, "cancel")}>
                  {t("Cancel")}
                </Button>
              )}
              {FINISHED.includes(m.status) && (
                <Button size="sm" variant="ghost" onClick={() => void command(m.id, "delete")}>
                  {t("Delete")}
                </Button>
              )}
            </div>
            {m.status === "awaiting_clarification" && (
              <div className="mt-2 flex flex-wrap gap-2">
                <Input
                  value={detailText}
                  onChange={(e) => setDetailText(e.target.value)}
                  aria-label={t("Add detail")}
                  placeholder={t("Add detail")}
                />
                <Button
                  size="sm"
                  disabled={!detailText.trim()}
                  onClick={() => void command(m.id, "clarify", { detail: detailText })}
                >
                  {t("Send")}
                </Button>
              </div>
            )}
            {open?.id === m.id && (
              <div className="mt-3 grid gap-2 text-sm">
                <ol className="grid gap-1">
                  {open.detail.tasks.map((task) => (
                    <li key={task.key}>
                      {task.agent_name}: {label(task.status)}
                      {task.depends_on.length > 0 && (
                        <span className="text-muted-foreground">
                          {" "}
                          {t("(after {steps})", { steps: task.depends_on.join(", ") })}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
                {m.status === "awaiting_approval" && (
                  <div className="flex flex-wrap gap-2">
                    <Input
                      value={revision}
                      onChange={(e) => setRevision(e.target.value)}
                      aria-label={t("Change the plan")}
                      placeholder={t("Change the plan")}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !revision.trim()}
                      onClick={() => {
                        void command(m.id, "replan", { instruction: revision });
                        setRevision("");
                      }}
                    >
                      {t("Re-plan")}
                    </Button>
                  </div>
                )}
                {open.detail.messages
                  .filter((x) => x.kind === "correction_request")
                  .map((x, i) => (
                    <p key={i} className="text-muted-foreground">
                      {label(x.kind)} ({x.recipient}): {x.body}
                    </p>
                  ))}
                {open.detail.mission.verification?.scores && (
                  <p>
                    {Object.entries(open.detail.mission.verification.scores)
                      .map(([name, value]) => `${label(name)} ${value}%`)
                      .join(" · ")}
                  </p>
                )}
                {open.detail.mission.verification && (
                  <div>
                    <p className="font-medium">{label(open.detail.mission.verification.outcome)}</p>
                    <ul className="list-disc pl-5">
                      {open.detail.mission.verification.findings.map((f, i) => (
                        <li key={i}>{f.issue}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-muted-foreground">
                  {t(
                    "{calls} model calls, {input} input and {output} output tokens",
                    open.detail.usage,
                  )}
                </p>
                {open.detail.artifacts.map((a) => (
                  <a
                    key={a.id}
                    className="underline"
                    href={"/v1/workforce/artifacts/" + a.id}
                    download
                  >
                    {t("Download deliverable v{version}", a)}
                  </a>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>

      <Button
        variant="ghost"
        onClick={() =>
          void run(async () =>
            setStats(stats ? null : (await callApi("workforce/performance")).specialists),
          )
        }
      >
        {t("Specialist performance")}
      </Button>
      {stats && (
        <ul className="grid gap-1 text-sm">
          {stats.length === 0 && <li>{t("No finished missions yet.")}</li>}
          {stats.map((a) => (
            <li key={a.agent_id}>
              {a.name}: {t("{verified} of {tasks} tasks in verified missions", a)}
            </li>
          ))}
        </ul>
      )}

      <details>
        <summary className="cursor-pointer font-medium">{t("My specialists and teams")}</summary>
        <div className="mt-3 grid gap-2">
          <Input
            value={agentName}
            onChange={(e) => setAgentName(e.target.value)}
            aria-label={t("Specialist name")}
            placeholder={t("Specialist name")}
            maxLength={80}
          />
          <select
            className="rounded-md border bg-background p-2 text-sm"
            aria-label={t("Based on")}
            value={agentBase}
            onChange={(e) => setAgentBase(e.target.value)}
          >
            <option value="">{t("Based on")}</option>
            {data.specialists
              .filter((a) => a.category !== "governance")
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
          <Textarea
            value={agentStyle}
            onChange={(e) => setAgentStyle(e.target.value)}
            aria-label={t("How it should work for you")}
            placeholder={t("How it should work for you")}
            maxLength={2000}
          />
          <Button
            disabled={busy || !agentName.trim() || !agentBase || !agentStyle.trim()}
            onClick={() =>
              void run(async () => {
                await callApi("workforce/agents", {
                  name: agentName,
                  base: agentBase,
                  instructions: agentStyle,
                });
                setAgentName("");
                setAgentStyle("");
              })
            }
          >
            {t("Save specialist")}
          </Button>
          {data.limits.teams > 0 && (
            <>
              <Input
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                aria-label={t("Team name")}
                placeholder={t("Team name")}
                maxLength={80}
              />
              <select
                multiple
                className="h-32 rounded-md border bg-background p-2 text-sm"
                aria-label={t("Team members")}
                value={members}
                onChange={(e) => setMembers(Array.from(e.target.selectedOptions, (o) => o.value))}
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <Button
                disabled={
                  busy ||
                  !teamName.trim() ||
                  !members.length ||
                  members.length > data.limits.specialists
                }
                onClick={() =>
                  void run(async () => {
                    await callApi("workforce/teams", { name: teamName, members });
                    setTeamName("");
                    setMembers([]);
                  })
                }
              >
                {t("Save team")}
              </Button>
            </>
          )}
        </div>
      </details>
    </div>
  );
}
