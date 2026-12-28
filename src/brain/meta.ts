import type { MemoryCategory } from "@/domain/types";

export const CATEGORY_META: Record<MemoryCategory, { label: string; description: string }> = {
  identity: {
    label: "Identity",
    description: "Who you are and the personal context you chose to share.",
  },
  preference: {
    label: "Preferences",
    description: "Communication style, working habits, tools and recurring choices.",
  },
  relationship: {
    label: "Relationships",
    description: "People and professional contacts you authorized Trinity to remember.",
  },
  episodic: {
    label: "Episodes",
    description: "Past conversations, experiences and relevant events.",
  },
  procedural: {
    label: "Procedures",
    description: "Your routines and the way you like things done.",
  },
  goal: { label: "Goals", description: "Short-term objectives, long-term ambitions and progress." },
  business: {
    label: "Business",
    description: "Company knowledge, projects and commercial context you authorized.",
  },
  feedback: {
    label: "Feedback",
    description: "Suggestions you accepted or rejected, and your corrections.",
  },
};

export const CYCLE: { name: string; description: string }[] = [
  { name: "Observe", description: "Notices what you say and do inside Trinity." },
  { name: "Understand", description: "Works out what it means for you." },
  { name: "Anticipate", description: "Spots what you are likely to need next." },
  { name: "Plan", description: "Prepares steps and the permissions they need." },
  { name: "Act", description: "Carries out only what you authorized." },
  { name: "Verify", description: "Checks the result before reporting it." },
  { name: "Learn", description: "Asks you to confirm what it should remember." },
];

export function downloadText(filename: string, content: string, type = "application/json"): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
