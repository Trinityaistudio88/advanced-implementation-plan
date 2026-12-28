import type { Definition } from "./graph";

/** Starting points only. Saving one creates a draft; nothing runs until it is published. */
export const TEMPLATES: {
  id: string;
  name: string;
  description: string;
  category: "Business" | "Content" | "Research" | "Productivity" | "Development";
  definition: Definition;
}[] = [
  {
    id: "morning_briefing",
    category: "Productivity",
    name: "Morning briefing",
    description: "Every weekday, write a short plan for the day and notify you.",
    definition: {
      schema: 1,
      trigger: {
        type: "schedule",
        schedule: { at: "07:00", timezone: "UTC", days: [1, 2, 3, 4, 5] },
      },
      nodes: [
        {
          id: "brief",
          type: "ai",
          label: "Write the briefing",
          config: { instructions: "Write a short, practical plan for a focused work day." },
        },
        {
          id: "send",
          type: "notify",
          label: "Notify me",
          config: { message: "{{steps.brief.output}}" },
        },
      ],
      edges: [{ from: "brief", to: "send" }],
    },
  },
  {
    id: "page_report",
    category: "Research",
    name: "Web page report",
    description: "Read a public page, summarize it and ask before sharing the result.",
    definition: {
      schema: 1,
      trigger: { type: "manual" },
      nodes: [
        {
          id: "read",
          type: "action",
          label: "Read the page",
          config: { tool: "browser.read", input: { url: "https://example.com/" } },
        },
        {
          id: "summary",
          type: "ai",
          label: "Summarize",
          config: {
            instructions: "Summarize the page in five points.",
            data: "{{steps.read.output}}",
          },
        },
        {
          id: "review",
          type: "approval",
          label: "Review",
          config: { message: "{{steps.summary.output}}" },
        },
        {
          id: "done",
          type: "notify",
          label: "Notify me",
          config: { message: "{{steps.summary.output}}" },
        },
        {
          id: "problem",
          type: "notify",
          label: "Report a problem",
          config: { message: "The page could not be read." },
        },
      ],
      edges: [
        { from: "read", to: "summary" },
        { from: "read", to: "problem", when: "failure" },
        { from: "summary", to: "review" },
        { from: "review", to: "done" },
      ],
    },
  },
  {
    id: "research_report",
    category: "Research",
    name: "Researched report",
    description: "Hand a research objective to your specialists, then notify you.",
    definition: {
      schema: 1,
      trigger: { type: "manual" },
      nodes: [
        {
          id: "team",
          type: "agent",
          label: "Specialist mission",
          config: {
            objective: "Research the market, analyze competitors and report on: {{input.topic}}",
          },
        },
        {
          id: "send",
          type: "notify",
          label: "Notify me",
          config: { message: "{{steps.team.output}}" },
        },
      ],
      edges: [{ from: "team", to: "send" }],
    },
  },
  {
    id: "urgent_triage",
    category: "Business",
    name: "Urgent request triage",
    description: "Receive a signed event, and escalate only when it says it is urgent.",
    definition: {
      schema: 1,
      trigger: { type: "webhook" },
      nodes: [
        {
          id: "urgent",
          type: "condition",
          label: "Is it urgent?",
          config: { left: "input.priority", op: "eq", right: "urgent" },
        },
        {
          id: "alert",
          type: "notify",
          label: "Alert me",
          config: { message: "Urgent: {{input.subject}}" },
        },
        {
          id: "later",
          type: "notify",
          label: "File it",
          config: { message: "For later: {{input.subject}}" },
        },
      ],
      edges: [
        { from: "urgent", to: "alert", when: "true" },
        { from: "urgent", to: "later", when: "false" },
      ],
    },
  },
];

/** The common shape: ask for the facts, draft, let the owner check, keep the document. */
const drafted = (
  id: string,
  category: (typeof TEMPLATES)[number]["category"],
  name: string,
  description: string,
  question: string,
  instructions: string,
): (typeof TEMPLATES)[number] => ({
  id,
  category,
  name,
  description,
  definition: {
    schema: 1,
    trigger: { type: "manual" },
    nodes: [
      { id: "facts", type: "ask", label: "Ask me", config: { message: question } },
      {
        id: "draft",
        type: "ai",
        label: "Draft it",
        config: { instructions, data: "{{steps.facts.output}}" },
      },
      {
        id: "review",
        type: "approval",
        label: "Review",
        config: { message: "{{steps.draft.output}}" },
      },
      {
        id: "keep",
        type: "artifact",
        label: "Save the document",
        config: { name, content: "{{steps.draft.output}}" },
      },
    ],
    edges: [
      { from: "facts", to: "draft" },
      { from: "draft", to: "review" },
      { from: "review", to: "keep" },
    ],
  },
});

TEMPLATES.push(
  drafted(
    "proposal",
    "Business",
    "Client proposal",
    "Turn a few facts into a proposal you approve before it is saved.",
    "Who is the client, what do they need, what will you deliver and at what price?",
    "Write a clear one page proposal with scope, deliverables, price and next step. Use only the facts given.",
  ),
  drafted(
    "meeting_followup",
    "Business",
    "Meeting follow-up",
    "Decisions, owners and dates from your meeting notes, plus a follow-up message.",
    "Paste your meeting notes.",
    "List decisions, then actions with owner and date, then a short follow-up message. Do not invent names or dates.",
  ),
  drafted(
    "content_week",
    "Content",
    "Week of social posts",
    "Seven post drafts for your offer. Nothing is published.",
    "What do you offer, to whom, and on which network?",
    "Write seven distinct post drafts with a hook, body and call to action. Invent no results or testimonials.",
  ),
  drafted(
    "video_script",
    "Content",
    "Short video script",
    "A shot by shot script and narration. It writes the plan, not the video.",
    "What is the video about, who is it for and how long?",
    "Write a shot list with on-screen action, narration and on-screen text for each shot.",
  ),
  drafted(
    "compare_options",
    "Research",
    "Decision comparison",
    "Compare options you name and get a recommendation with its reasons.",
    "Which options are you choosing between, and what matters most?",
    "Compare the options in a table, then recommend one with reasons. Say which claims you could not check.",
  ),
  drafted(
    "weekly_plan",
    "Productivity",
    "Weekly plan",
    "Priorities and a realistic schedule from your list.",
    "What must happen this week, and how much time do you have?",
    "Order the work by importance, spread it over the week and name what will not fit.",
  ),
  drafted(
    "bug_report",
    "Development",
    "Bug report",
    "A reproducible report from a rough description.",
    "What happened, what did you expect and what did you do?",
    "Write a bug report with title, steps, expected, actual and missing information.",
  ),
  drafted(
    "release_notes",
    "Development",
    "Release notes",
    "Plain release notes from a list of changes.",
    "Paste the list of changes.",
    "Write release notes grouped into new, improved and fixed, in plain language.",
  ),
);
