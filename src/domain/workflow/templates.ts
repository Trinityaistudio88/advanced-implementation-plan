import type { Definition } from "./graph";

/** Starting points only. Saving one creates a draft; nothing runs until it is published. */
export const TEMPLATES: {
  id: string;
  name: string;
  description: string;
  definition: Definition;
}[] = [
  {
    id: "morning_briefing",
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
