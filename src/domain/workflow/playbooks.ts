import { FILE_SLOTS } from "../actions/connectors";
import type { Definition, WorkflowNode } from "./graph";

/** Ready-made automations that need the owner's own connections. Each is only a draft: it is
 * validated, reviewed and published like any other. */
const app = (
  id: string,
  label: string,
  connectionId: string,
  tool: string,
  args: Record<string, string>,
): WorkflowNode => ({
  id,
  type: "action",
  label,
  config: { tool: "app.call", input: { connectionId, tool, arguments: args } },
});

export function morningBriefing(input: {
  googleId: string;
  timezone: string;
  at: string;
  github?: { connectionId: string; owner: string; repo: string };
}): Definition {
  const sources = [
    app("calendar", "Today's calendar", input.googleId, "agenda", {}),
    app("mail", "Unread email", input.googleId, "unread_mail", {}),
    {
      id: "tasks",
      type: "recall" as const,
      label: "Open tasks",
      config: { query: "tasks", source: "tasks" },
    },
    ...(input.github
      ? [
          app("project", "Project updates", input.github.connectionId, "open_issues", {
            owner: input.github.owner,
            repo: input.github.repo,
          }),
        ]
      : []),
  ];
  const data = sources.map((n) => `## ${n.label}\n{{steps.${n.id}.output}}`).join("\n");
  return {
    schema: 1,
    trigger: {
      type: "schedule",
      schedule: { at: input.at, timezone: input.timezone, days: [0, 1, 2, 3, 4, 5, 6] },
    },
    nodes: [
      ...sources,
      {
        id: "brief",
        type: "ai",
        label: "Prioritize",
        config: {
          instructions:
            "Write a prioritized morning briefing. For each point name the source it came from and suggest one action. Say which sources were empty.",
          data,
        },
      },
      {
        id: "send",
        type: "notify",
        label: "Notify me",
        config: { message: "{{steps.brief.output}}" },
      },
    ],
    edges: [...sources.map((n) => ({ from: n.id, to: "brief" })), { from: "brief", to: "send" }],
  };
}

/** Read up to three files, draft corrected versions, open one pull request. The person names the
 * files; a model only writes their content. The request step shows the exact new content for
 * approval, the repository's own checks run on it, and nothing is merged. */
export function repairPullRequest(input: {
  connectionId: string;
  owner: string;
  repo: string;
  paths: string[];
  problem: string;
}): Definition {
  const files = input.paths.slice(0, FILE_SLOTS.length).map((path, i) => ({
    path,
    slot: FILE_SLOTS[i]!,
    where: { owner: input.owner, repo: input.repo, path },
  }));
  const reads = files.map((f) =>
    app(`read${f.slot}`, `Read ${f.path}`.slice(0, 80), input.connectionId, "read_file", f.where),
  );
  const context = files.map((f) => `## ${f.path}\n{{steps.read${f.slot}.output}}`).join("\n");
  const fixes: WorkflowNode[] = files.map((f) => ({
    id: `fix${f.slot}`,
    type: "ai",
    label: `Draft ${f.path}`.slice(0, 80),
    config: {
      instructions: `Fix this problem: ${input.problem.slice(0, 1000)}\nReply with the complete corrected content of ${f.path} and nothing else: no explanation, no code fence. If this file needs no change, reply with it unchanged.`,
      data: context,
    },
  }));
  const written = Object.fromEntries(
    files.flatMap((f) => [
      [`path${f.slot}`, f.path],
      [`content${f.slot}`, `{{steps.fix${f.slot}.output}}`],
    ]),
  );
  return {
    schema: 1,
    trigger: { type: "manual" },
    nodes: [
      ...reads,
      ...fixes,
      app("request", "Open the pull request", input.connectionId, "open_pull_request", {
        owner: input.owner,
        repo: input.repo,
        ...written,
        title: `Fix ${files.map((f) => f.path).join(", ")}`.slice(0, 120),
        body: `Problem: ${input.problem.slice(0, 500)}\n\nDrafted by TRINITY. Review before merging.`,
      }),
    ],
    edges: files.flatMap((f) => [
      ...reads.map((r) => ({ from: r.id, to: `fix${f.slot}` })),
      { from: `fix${f.slot}`, to: "request" },
    ]),
  };
}
