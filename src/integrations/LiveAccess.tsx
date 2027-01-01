import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeAccessKey } from "@/domain/access-key";
import { accessEmail } from "@/domain/customer-workspace";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

const ERRORS = {
  rejected: "Access could not be completed. Check your details or request a new code.",
  unconfigured: "Sign-in is not set up on this site yet. You can explore the demonstration.",
  invalid_key: "That key was not accepted. Copy it exactly from your purchase email.",
  access_inactive: "This key has no active plan. Contact the seller if you believe this is wrong.",
};

/** The real access flow. Never stores an access code or reports a simulated sign-in. */
export function LiveAccess({ onAuthenticated }: { onAuthenticated: () => Promise<void> }) {
  const { t } = useI18n();
  const [stage, setStage] = useState<"key" | "email" | "code">("key");
  const [key, setKey] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<keyof typeof ERRORS | null>(null);
  const [requested, setRequested] = useState(false);
  const inFlight = useRef(false);
  const validEmail = accessEmail(email);
  async function submit() {
    const ready = { key: !!key.trim(), email: !!validEmail, code: !!token.trim() }[stage];
    if (inFlight.current || !ready) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (stage === "key") {
        const normalized = normalizeAccessKey(key);
        if (!normalized) throw new Error("invalid_key");
        await callApi("auth/key", { key: normalized });
        setKey("");
        await onAuthenticated();
      } else if (stage === "email") {
        await callApi("auth/request", { email: validEmail });
        setRequested(true);
        setStage("code");
      } else {
        await callApi("auth/consume", { token: token.trim() });
        setToken("");
        await onAuthenticated();
      }
    } catch (failure) {
      // A site with no server behind it must not send the customer to re-check their details.
      const code = failure instanceof Error ? failure.message : "";
      setError(
        code === "backend_not_configured" || code === "keys_not_configured"
          ? "unconfigured"
          : code === "invalid_key" || code === "access_inactive"
            ? code
            : "rejected",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      className="grid gap-3 text-left"
      aria-label={t("Secure customer access")}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {stage === "key" ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t("Enter the access key from your purchase email.")}
          </p>
          <Input
            aria-label={t("Access key")}
            value={key}
            maxLength={64}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setKey(event.target.value)}
            placeholder="TRI-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
            className="font-mono uppercase"
            disabled={busy}
          />
          <Button type="submit" disabled={busy || !key.trim()}>
            {t("Unlock my plan")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setStage("email");
              setKey("");
              setError(null);
            }}
          >
            {t("Lost your key? Sign in with email")}
          </Button>
        </>
      ) : stage === "email" ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t("Use the email you bought your license with.")}
          </p>
          <Input
            type="email"
            autoComplete="email"
            aria-label={t("Email")}
            value={email}
            maxLength={254}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={t("Email")}
            disabled={busy}
          />
          <Button type="submit" disabled={busy || !validEmail}>
            {t("Request access code")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setStage("code");
              setError(null);
            }}
          >
            {t("I already have an access code")}
          </Button>
        </>
      ) : (
        <>
          {requested && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("If your email is eligible, check your inbox and spam for the access code.")}
            </p>
          )}
          <Input
            type="password"
            autoComplete="one-time-code"
            aria-label={t("Access code")}
            value={token}
            maxLength={256}
            onChange={(event) => setToken(event.target.value)}
            placeholder={t("Access code")}
            disabled={busy}
          />
          <Button type="submit" disabled={busy || !token.trim()}>
            {t("Sign in")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setStage("email");
              setToken("");
              setError(null);
              setRequested(false);
            }}
          >
            {t("Use a different email")}
          </Button>
        </>
      )}
      {busy && (
        <p role="status" className="text-sm">
          {t("Checking secure workspace…")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(ERRORS[error])}
        </p>
      )}
    </form>
  );
}
