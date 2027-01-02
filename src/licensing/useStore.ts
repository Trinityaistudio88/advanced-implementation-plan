import { useEffect, useState } from "react";
import type { Tier } from "@/domain/types";
import { callApi } from "@/integrations/api";

const PROBLEMS: Record<string, string> = {
  invalid_email: "Check the email address.",
  sign_in_to_upgrade: "This email already has a plan. Sign in with your key to upgrade.",
  too_many_attempts: "Too many attempts. Try again later.",
};

/** Whether the server can sell right now, and the one step that sends a buyer to pay. */
export function useStore() {
  const [open, setOpen] = useState(false);
  const [paid, setPaid] = useState(false);
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPaid(new URLSearchParams(window.location.search).get("paid") === "1");
    // No answer means no server to sell from: the page offers the free trial instead.
    callApi("store")
      .then((r) => setOpen(r.open === true))
      .catch(() => setOpen(false));
  }, []);

  async function buy(tier: Tier) {
    setProblem("");
    setBusy(true);
    try {
      const { url } = await callApi("buy", { email, tier });
      // Only the processor's own secure page may receive a buyer.
      if (typeof url !== "string" || !url.startsWith("https://")) throw new Error("no_page");
      window.location.assign(url);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setProblem(PROBLEMS[code] ?? "Checkout is not available right now. You were not charged.");
      setBusy(false);
    }
  }
  return { open, paid, email, setEmail, problem, busy, buy };
}
