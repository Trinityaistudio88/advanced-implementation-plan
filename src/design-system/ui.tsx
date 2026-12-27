import type { ReactNode } from "react";
import { AlertTriangle, FlaskConical, Inbox, Loader2, Lock, PlugZap } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/i18n";
import type { Confidence } from "@/domain/types";

/** Marks anything simulated. Used wherever demo data or scripted behaviour is shown. */
export function DemoTag({ children, className }: { children?: ReactNode; className?: string }) {
  const { t } = useI18n();
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border border-primary/30 px-2 py-0.5 text-[0.6875rem] font-medium text-primary", className)}>
      <FlaskConical className="size-3" aria-hidden />
      {children ?? t("Demonstration")}
    </span>
  );
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("eyebrow", className)}>{children}</p>;
}

export function PageHeader({ eyebrow, title, description, actions, demo }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode; demo?: boolean }) {
  return (
    <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? <Eyebrow className="mb-2">{eyebrow}</Eyebrow> : null}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl sm:text-4xl">{title}</h1>
          {demo ? <DemoTag /> : null}
        </div>
        {description ? <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Section({ title, description, action, children, className }: { title?: string; description?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("mb-10", className)}>
      {title ? (
        <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight">{title}</h2>
            {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Surface({ children, className, as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "article" | "li" | "section" }) {
  return <Tag className={cn("surface p-5", className)}>{children}</Tag>;
}

const LEVEL_CLASS = { ok: "bg-success", attention: "bg-warning", off: "bg-muted-foreground/50", error: "bg-destructive", live: "bg-primary" } as const;
export function StatusDot({ level, className }: { level: keyof typeof LEVEL_CLASS; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", LEVEL_CLASS[level], className)} />;
}

export function Pill({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "primary" | "success" | "warning" | "danger"; className?: string }) {
  const tones = {
    neutral: "bg-secondary text-muted-foreground",
    primary: "bg-primary/15 text-primary",
    success: "bg-success/15 text-success",
    warning: "bg-warning/15 text-warning",
    danger: "bg-destructive/15 text-destructive",
  } as const;
  return <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", tones[tone], className)}>{children}</span>;
}

/** Confidence is shown in words, never as an invented score. */
export function ConfidenceTag({ value }: { value: Confidence }) {
  const { t } = useI18n();
  const label = { low: t("Low confidence"), medium: t("Medium confidence"), high: t("High confidence") }[value];
  const filled = { low: 1, medium: 2, high: 3 }[value];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden className="flex gap-0.5">
        {[1, 2, 3].map((i) => (
          <span key={i} className={cn("h-2.5 w-1 rounded-full", i <= filled ? "bg-foreground/70" : "bg-foreground/15")} />
        ))}
      </span>
      {label}
    </span>
  );
}

type StateKind = "empty" | "loading" | "error" | "disconnected" | "denied";
const STATE_ICON = { empty: Inbox, loading: Loader2, error: AlertTriangle, disconnected: PlugZap, denied: Lock } as const;

/** One component for every non-content state: empty, loading, error, disconnected, permission-denied. */
export function StateView({ kind, title, description, action, className }: { kind: StateKind; title: string; description?: string; action?: ReactNode; className?: string }) {
  const Icon = STATE_ICON[kind];
  return (
    <div role={kind === "error" ? "alert" : "status"} className={cn("flex flex-col items-center justify-center rounded-2xl border border-dashed border-border px-6 py-12 text-center", className)}>
      <Icon aria-hidden className={cn("mb-4 size-6 text-muted-foreground", kind === "loading" && "animate-spin", kind === "error" && "text-destructive")} />
      <p className="text-sm font-medium">{title}</p>
      {description ? <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ChoiceChip({ selected, onClick, children, className, disabled }: { selected: boolean; onClick: () => void; children: ReactNode; className?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        selected ? "border-primary bg-primary/12 text-foreground" : "border-border text-muted-foreground hover:border-input hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Label + control row used across settings-style screens. */
export function SettingRow({ title, description, control, htmlFor }: { title: string; description?: string; control: ReactNode; htmlFor?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-hairline py-4 last:border-b-0">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-sm font-medium">
          {title}
        </label>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label} className="h-1 w-full overflow-hidden rounded-full bg-foreground/10">
      <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${v}%` }} />
    </div>
  );
}

/** Horizontal, scrollable tab strip. The active tab usually lives in the URL. */
export function TabStrip<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (id: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar -mx-5 mb-6 flex gap-1.5 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === value}
          onClick={() => onChange(tab.id)}
          className={cn(
            "inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 text-sm transition-colors",
            tab.id === value ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          {tab.label}
          {tab.count ? <span className={cn("rounded-full px-1.5 text-[0.6875rem] font-semibold", tab.id === value ? "bg-background/15" : "bg-secondary")}>{tab.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Large selectable card used for single-choice decisions (personality, autonomy, tier). */
export function RadioCard({ selected, onSelect, title, description, icon, footer, className }: { selected: boolean; onSelect: () => void; title: string; description: string; icon?: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn("grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] gap-x-4 rounded-2xl border p-4 text-left transition-colors", selected ? "border-primary bg-primary/8" : "border-border hover:border-input", className)}
    >
      <span className={cn("mt-0.5 flex size-9 items-center justify-center rounded-full", selected ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground")}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{description}</span>
        {footer}
      </span>
    </button>
  );
}
