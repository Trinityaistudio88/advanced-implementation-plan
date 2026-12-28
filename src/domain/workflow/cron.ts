/** Five-field cron (minute hour day month weekday): `*`, lists, ranges and steps. */
export interface Cron {
  minutes: number[];
  hours: number[];
  days: Set<number>;
  months: Set<number>;
  weekdays: Set<number>;
  /** Classic cron matches day OR weekday when both are restricted. */
  eitherDay: boolean;
}

const RANGES = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
] as const;

function field(text: string, min: number, max: number): number[] | null {
  const values = new Set<number>();
  for (const part of text.split(",")) {
    const match = /^(\*|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,2}))?$/.exec(part);
    if (!match) return null;
    const [, all, from, to, every] = match;
    const step = every === undefined ? 1 : Number(every);
    const start = all === "*" ? min : Number(from);
    // `5/10` means "from 5 upwards", a bare `5` means only 5.
    const end = all === "*" || (every !== undefined && to === undefined) ? max : Number(to ?? from);
    if (!step || start < min || end > max || start > end) return null;
    for (let v = start; v <= end; v += step) values.add(v);
  }
  return [...values].sort((a, b) => a - b);
}

export function parseCron(expression: unknown): Cron | null {
  if (typeof expression !== "string" || expression.length > 100) return null;
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const parsed = parts.map((p, i) => field(p, RANGES[i]![0], RANGES[i]![1]));
  if (parsed.some((p) => !p)) return null;
  const [minutes, hours, days, months, weekdays] = parsed as number[][];
  const cron: Cron = {
    minutes: minutes!,
    hours: hours!,
    days: new Set(days),
    months: new Set(months),
    weekdays: new Set(weekdays!.map((d) => d % 7)),
    eitherDay: !parts[2]!.startsWith("*") && !parts[4]!.startsWith("*"),
  };
  // Rejects dates that never occur, such as 30 February.
  const longest = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const possible = cron.eitherDay || months!.some((m) => days!.some((d) => d <= longest[m - 1]!));
  return possible ? cron : null;
}

export function matchesDay(cron: Cron, date: Date): boolean {
  if (!cron.months.has(date.getUTCMonth() + 1)) return false;
  const day = cron.days.has(date.getUTCDate());
  const weekday = cron.weekdays.has(date.getUTCDay());
  return cron.eitherDay ? day || weekday : day && weekday;
}
