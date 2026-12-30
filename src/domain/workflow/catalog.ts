import { TEMPLATES } from "./templates";
import { toBundle } from "./skill";
import { parsePlugin, PLUGIN_FORMAT, type PluginManifest } from "./plugin";

/** Repository-owned, declarative starter kits. They are not publisher-signed by default.
 * The server still applies the regular publisher trust and review policy before install.
 */
const entries = [
  {
    key: "daily-planning-kit",
    name: "Daily planning kit",
    description: "Create a practical weekly plan with owner review.",
    template: "weekly_plan",
  },
  {
    key: "client-success-kit",
    name: "Client success kit",
    description: "Draft a client proposal from confirmed facts.",
    template: "proposal",
  },
  {
    key: "meeting-notes-kit",
    name: "Meeting notes kit",
    description: "Turn meeting notes into decisions and follow-ups.",
    template: "meeting_followup",
  },
  {
    key: "decision-support-kit",
    name: "Decision support kit",
    description: "Compare alternatives and identify evidence gaps.",
    template: "compare_options",
  },
  {
    key: "creative-script-kit",
    name: "Creative script kit",
    description: "Draft a reviewed shot list and narration.",
    template: "video_script",
  },
] as const;

export function curatedCatalog(): PluginManifest[] {
  return entries.map((entry) => {
    const template = TEMPLATES.find((t) => t.id === entry.template);
    if (!template || template.definition.trigger.type !== "manual")
      throw new Error("curated_template_missing");
    const manifest: PluginManifest = {
      format: PLUGIN_FORMAT,
      key: entry.key,
      name: entry.name,
      version: "1.0.0",
      publisher: "TRINITY",
      description: entry.description,
      permissions: [],
      skills: [toBundle("Kit: " + template.name, template.description, template.definition)],
    };
    const parsed = parsePlugin(manifest);
    if (!parsed.ok) throw new Error("curated_template_invalid");
    return parsed.manifest;
  });
}
