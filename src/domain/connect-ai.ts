/** Lets a customer paste a provider key without first saying which provider it is. */
export const AI_PROVIDERS = {
  openai: { name: "OpenAI", keyPage: "https://platform.openai.com/api-keys" },
  anthropic: { name: "Claude", keyPage: "https://console.anthropic.com/settings/keys" },
  google: { name: "Gemini", keyPage: "https://aistudio.google.com/apikey" },
} as const;
export type AiProvider = keyof typeof AI_PROVIDERS;

/** Null when the prefix is not one of the known ones, so the customer chooses. */
export function detectProvider(key: string): AiProvider | null {
  const value = key.trim();
  if (value.startsWith("sk-ant-")) return "anthropic";
  if (value.startsWith("AIza")) return "google";
  return value.startsWith("sk-") ? "openai" : null;
}
