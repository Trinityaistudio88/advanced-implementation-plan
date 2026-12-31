import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { accessEmail } from "@/domain/customer-workspace";
import { useI18n } from "@/i18n";
import { callApi } from "./api";

/** The real access flow. Never stores an access code or reports a simulated sign-in. */
export function LiveAccess({ onAuthenticated }: { onAuthenticated: () => Promise<void> }) {
  const { t } = useI18n();
  const [stage, setStage] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"rejected" | "unconfigured" | null>(null);
  const [requested, setRequested] = useState(false);
  const inFlight = useRef(false);
  const validEmail = accessEmail(email);
  async function submit() {
    if (inFlight.current || (stage === "email" ? !validEmail : !token.trim())) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (stage === "email") {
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
      setError(
        failure instanceof Error && failure.message === "backend_not_configured"
          ? "unconfigured"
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
      {stage === "email" ? (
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
          {error === "unconfigured"
            ? t("Sign-in is not set up on this site yet. You can explore the demonstration.")
            : t("Access could not be completed. Check your details or request a new code.")}
        </p>
      )}
    </form>
  );
}
