import { createFileRoute } from "@tanstack/react-router";
import { ChoiceChip, PageHeader } from "@/design-system/ui";
import { PULSE_STATES } from "@/domain/types";
import { useI18n } from "@/i18n";
import { PULSE_LABELS } from "@/pulse/states";
import { TrinityPulse } from "@/pulse/TrinityPulse";
import { services } from "@/services";
import { useApp } from "@/store/store";

export const Route = createFileRoute("/pulse")({
  head: () => ({
    meta: [
      { title: "Pulse lab — TRINITY ONE" },
      {
        name: "description",
        content:
          "Try every state of TRINITY PULSE, the living orb at the centre of your assistant.",
      },
      { property: "og:title", content: "Pulse lab — TRINITY ONE" },
      {
        property: "og:description",
        content:
          "Try every state of TRINITY PULSE, the living orb at the centre of your assistant.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PulseLab,
});

function PulseLab() {
  const { t } = useI18n();
  const pulse = useApp((s) => s.pulse);
  return (
    <>
      <PageHeader
        eyebrow="TRINITY PULSE"
        title={t("Pulse lab")}
        demo
        description={t(
          "Switch between the fourteen states to see how your assistant shows what it is doing.",
        )}
      />
      <TrinityPulse showLabel className="mx-auto w-80 max-w-[85vw] sm:w-[30rem]" />
      <div className="mt-8 flex flex-wrap justify-center gap-2">
        {PULSE_STATES.map((x) => (
          <ChoiceChip key={x} selected={pulse === x} onClick={() => services.assistant.setPulse(x)}>
            {t(PULSE_LABELS[x])}
          </ChoiceChip>
        ))}
      </div>
    </>
  );
}
