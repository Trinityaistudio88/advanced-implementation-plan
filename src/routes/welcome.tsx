import { createFileRoute } from "@tanstack/react-router";
import { Onboarding } from "@/onboarding/Onboarding";

export const Route = createFileRoute("/welcome")({
  validateSearch: (search: Record<string, unknown>): { step?: number } => {
    const step = Number(search["step"]);
    return Number.isInteger(step) && step >= 2 && step <= 8 ? { step } : {};
  },
  head: () => ({
    meta: [
      { title: "Welcome — TRINITY ONE" },
      {
        name: "description",
        content:
          "Create your personal intelligence in a few minutes: name it, choose its personality and decide how much it may do for you.",
      },
      { property: "og:title", content: "Welcome — TRINITY ONE" },
      {
        property: "og:description",
        content: "Create your personal intelligence in a few minutes.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: WelcomePage,
});

function WelcomePage() {
  const { step } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <Onboarding
      step={step ?? 1}
      onStep={(next) => void navigate({ to: ".", search: next > 1 ? { step: next } : {} })}
    />
  );
}
