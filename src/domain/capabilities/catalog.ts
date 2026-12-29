/** Integrations the owner can look for. Being listed here says nothing about being connected;
 * `how` states the only supported way to connect it today. */
export interface CatalogEntry {
  id: string;
  name: string;
  category: string;
  enables: string;
  /** app: built-in connector. mcp: any compatible MCP server. none: nothing exists yet. */
  how: "app" | "mcp" | "none";
}

const e = (
  id: string,
  name: string,
  category: string,
  how: CatalogEntry["how"],
  enables: string,
): CatalogEntry => ({ id, name, category, how, enables });

export const CATALOG: readonly CatalogEntry[] = [
  e("github", "GitHub", "Software development", "app", "Repositories, issues and pull requests"),
  e("google", "Google (Drive, Gmail, Calendar)", "Productivity", "app", "Files, mail and events"),
  e("notion", "Notion", "Productivity", "app", "Pages and notes"),
  e("slack", "Slack", "Communication", "app", "Channel messages"),
  e("discord", "Discord", "Communication", "app", "Server messages"),
  e("telegram", "Telegram", "Communication", "app", "Bot messages"),
  e("gohighlevel", "GoHighLevel", "Business management", "app", "Contacts"),
  e("hubspot", "HubSpot", "Business management", "app", "Contacts"),
  e("supabase", "Supabase", "Databases", "mcp", "Database and project operations"),
  e("stripe", "Stripe", "Finance", "mcp", "Payments data"),
  e("vercel", "Vercel", "Cloud infrastructure", "mcp", "Deployments and logs"),
  e("cloudflare", "Cloudflare", "Cloud infrastructure", "mcp", "Workers, DNS and storage"),
  e("render", "Render", "Cloud infrastructure", "mcp", "Services and deploys"),
  e("canva", "Canva", "Creative production", "mcp", "Designs"),
  e("elevenlabs", "ElevenLabs", "Creative production", "mcp", "Narration and speech"),
  e("hermes", "Hermes Agent", "Automation", "app", "Approved remote run admission and monitoring"),
  e("n8n", "n8n", "Automation", "mcp", "Run workflows you expose as MCP tools"),
  e("media", "Image and video generator", "Creative production", "mcp", "Images and video"),
  e("social", "Social publishing", "Social media", "mcp", "Posts, schedules and analytics"),
];

/** Abilities an objective can require, found by plain words in English or Spanish. */
export const ABILITIES: readonly {
  id: string;
  name: string;
  asks: RegExp;
  /** Words that show a capability can do it. */
  provides: RegExp;
  /** Catalog entries that could supply it. */
  from: string[];
}[] = [
  {
    id: "research",
    name: "Research",
    asks: /research|competitor|market|analy[sz]|investiga|competencia|mercado|anali[sz]/i,
    provides: /research|analy|browser|public web page|search/i,
    from: [],
  },
  {
    id: "writing",
    name: "Writing and strategy",
    asks: /write|draft|caption|strategy|plan\b|script|redacta|escrib|estrategia|gui[oó]n|texto/i,
    provides: /ai model|writ|draft|strateg/i,
    from: [],
  },
  {
    id: "image",
    name: "Image generation",
    asks: /\b(image|picture|poster|logo|brand(ing)? visual|imagen|cartel|logotipo)\b/i,
    provides: /(generate|create|make).{0,30}(image|picture)|image.{0,10}generat/i,
    from: ["media", "canva"],
  },
  {
    id: "video",
    name: "Video generation and editing",
    asks: /video|cinematic|reel|film|cinematogr|pel[ií]cula/i,
    provides: /(generate|create|edit|render).{0,30}video|video.{0,10}(generat|edit)/i,
    from: ["media"],
  },
  {
    id: "voice",
    name: "Speech and narration",
    asks: /narrat|voice.?over|audio|narraci[oó]n|locuci[oó]n/i,
    provides: /speech|narrat|text.to.speech|voice/i,
    from: ["elevenlabs"],
  },
  {
    id: "publish",
    name: "Social publishing and scheduling",
    asks: /publish|post (it|them|to)|social (media|account)|instagram|tiktok|publica|redes sociales/i,
    provides: /publish|(create|schedule).{0,20}post/i,
    from: ["social"],
  },
  {
    id: "email",
    name: "Email",
    asks: /\b(e-?mail|inbox|gmail|correo)\b/i,
    provides: /mail/i,
    from: ["google"],
  },
  {
    id: "calendar",
    name: "Calendar",
    asks: /calendar|meeting|appointment|agenda|reuni[oó]n|cita\b|calendario/i,
    provides: /calendar|event/i,
    from: ["google"],
  },
  {
    id: "code",
    name: "Code and repositories",
    asks: /repositor|pull request|deploy|bug|codebase|c[oó]digo|despliegue/i,
    provides: /repositor|pull request|issue|deploy/i,
    from: ["github", "vercel"],
  },
  {
    id: "crm",
    name: "Customers and CRM",
    asks: /\bcrm\b|customer|lead\b|client|contacto|cliente/i,
    provides: /contact|crm/i,
    from: ["gohighlevel", "hubspot"],
  },
  {
    id: "message",
    name: "Team messaging",
    asks: /slack|discord|telegram|send .{0,20}message|env[ií]a.{0,20}mensaje/i,
    provides: /message/i,
    from: ["slack", "discord", "telegram"],
  },
];
