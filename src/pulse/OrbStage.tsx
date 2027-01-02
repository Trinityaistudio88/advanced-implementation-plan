import type { ReactNode } from "react";

/** The orb framed by slow instrument rings, with side readouts where the screen is wide. */
export function OrbStage({
  children,
  left,
  right,
}: {
  children: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="grid w-full items-center xl:grid-cols-[1fr_auto_1fr] xl:gap-8">
      <div className="hidden justify-self-end xl:block">{left}</div>
      <div className="relative mx-auto grid place-items-center">
        <svg aria-hidden viewBox="0 0 200 200" className="pointer-events-none absolute size-full">
          <g fill="none" stroke="var(--primary)">
            <circle
              className="hud-spin"
              cx="100"
              cy="100"
              r="92"
              strokeOpacity="0.35"
              strokeWidth="0.4"
              strokeDasharray="1 5"
            />
            <circle
              className="hud-spin-back"
              cx="100"
              cy="100"
              r="80"
              strokeOpacity="0.45"
              strokeWidth="0.6"
              strokeDasharray="60 190"
            />
          </g>
        </svg>
        {children}
      </div>
      <div className="hidden justify-self-start xl:block">{right}</div>
    </div>
  );
}

export function Readout({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="surface rise min-w-40 px-5 py-4 text-left">
      <p className="eyebrow">{label}</p>
      <p className="font-display mt-1 text-3xl">{value}</p>
    </div>
  );
}
