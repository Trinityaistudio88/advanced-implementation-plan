import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AI_PROVIDERS, detectProvider, type AiProvider } from "@/domain/connect-ai";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

type Choice = { provider: AiProvider; configured: boolean; models: string[] };

/** Paste a key, press one button: it is saved encrypted, checked and selected. */
export function LiveConnectAI({ onChange }: { onChange?: () => void }) {
  const { t } = useI18n();
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [key, setKey] = useState("");
  const [picked, setPicked] = useState<AiProvider | "">("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    try {
      setChoices((await callApi("connections")).providers ?? []);
    } catch {
      setChoices(null);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!choices) return null;
  const available = choices.filter((c) => c.models.length);
  const provider = picked || detectProvider(key);
  const target = available.find((c) => c.provider === provider);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setMessage("");
    try {
      setMessage(await work());
    } catch {
      setMessage(t("That did not work. Check the key and try again."));
    }
    await refresh();
    onChange?.();
    setBusy(false);
  }

  const connect = (to: Choice) =>
    run(async () => {
      const secret = key.trim();
      setKey("");
      await callApi("connections", { provider: to.provider, secret, consent: true });
      const model = to.models[0]!;
      const { metadata } = await callApi("connections/verify", {
        provider: to.provider,
        model,
        consent: true,
      });
      if (metadata.status !== "available")
        return t("The key was saved, but {name} did not accept it. Check it and try again.", {
          name: AI_PROVIDERS[to.provider].name,
        });
      const { limits } = await callApi("budget");
      await callApi("budget", {
        ...limits,
        preferred: "byok/" + to.provider + "/" + model,
      });
      return t("{name} is connected and answers your chats now.", {
        name: AI_PROVIDERS[to.provider].name,
      });
    });

  return (
    <section className="grid gap-3 rounded-xl border p-4" aria-label={t("Connect your own AI")}>
      <h3 className="font-semibold">{t("Connect your own AI")}</h3>
      {!available.length ? (
        <p className="text-sm text-muted-foreground">{t("Provider not yet available.")}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t("Get a key, paste it here, done. Your provider bills you and no tokens are used.")}
          </p>
          <div className="flex flex-wrap gap-3 text-sm">
            {available.map((c) => (
              <a
                key={c.provider}
                className="font-medium text-primary-text underline"
                href={AI_PROVIDERS[c.provider].keyPage}
                target="_blank"
                rel="noreferrer"
              >
                {t("Your {name} key page", { name: AI_PROVIDERS[c.provider].name })}
              </a>
            ))}
          </div>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (target) void connect(target);
            }}
          >
            <Input
              type="password"
              autoComplete="off"
              aria-label={t("Provider API key")}
              placeholder={t("Paste your key")}
              value={key}
              maxLength={512}
              onChange={(e) => {
                setKey(e.target.value);
                setPicked("");
              }}
            />
            {key.trim() && !detectProvider(key) && (
              <select
                className="rounded-md border bg-background p-2"
                aria-label={t("AI provider")}
                value={picked}
                onChange={(e) => setPicked(e.target.value as AiProvider | "")}
              >
                <option value="">{t("Which provider is this key from?")}</option>
                {available.map((c) => (
                  <option key={c.provider} value={c.provider}>
                    {AI_PROVIDERS[c.provider].name}
                  </option>
                ))}
              </select>
            )}
            <Button type="submit" disabled={busy || !key.trim() || !target}>
              {target
                ? t("Connect {name}", { name: AI_PROVIDERS[target.provider].name })
                : t("Connect")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t(
                "Connecting sends your requests to that provider, which may charge your account. Use an API key, not a subscription password.",
              )}
            </p>
          </form>
        </>
      )}
      {choices
        .filter((c) => c.configured)
        .map((c) => (
          <div key={c.provider} className="flex items-center justify-between gap-3 text-sm">
            <span>
              {AI_PROVIDERS[c.provider].name} · {t("Key saved")}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await callApi("connections", { provider: c.provider }, "DELETE");
                  const { limits, preferences } = await callApi("budget");
                  if (preferences?.preferred?.startsWith("byok/" + c.provider + "/"))
                    await callApi("budget", { ...limits, preferred: null });
                  return t("Disconnected.");
                })
              }
            >
              {t("Disconnect provider")}
            </Button>
          </div>
        ))}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </section>
  );
}
