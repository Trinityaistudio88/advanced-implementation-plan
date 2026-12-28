/** Inbox preferences. Times are wall-clock "HH:MM" in the chosen IANA timezone. */
export interface InboxPreferences {
  timezone: string;
  quietStart: string | null;
  quietEnd: string | null;
  digestAt: string | null;
  /** 0 is off. An unread notice older than this is also emailed. */
  emailAfterHours: number;
}
export const EMAIL_AFTER_HOURS = [0, 1, 4, 24];

export const DEFAULT_INBOX: InboxPreferences = {
  timezone: "UTC",
  quietStart: null,
  quietEnd: null,
  digestAt: null,
  emailAfterHours: 0,
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

function wall(timezone: string, at: Date) {
  const part = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${part["year"]}-${part["month"]}-${part["day"]}`,
    minute: Number(part["hour"]) * 60 + Number(part["minute"]),
  };
}

export function parseInbox(value: unknown): InboxPreferences | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const time = (x: unknown) => x === null || (typeof x === "string" && TIME.test(x));
  if (typeof v["timezone"] !== "string" || v["timezone"].length > 60) return null;
  if (![v["quietStart"], v["quietEnd"], v["digestAt"]].every(time)) return null;
  if ((v["quietStart"] === null) !== (v["quietEnd"] === null)) return null;
  if (v["quietStart"] !== null && v["quietStart"] === v["quietEnd"]) return null;
  const emailAfterHours = v["emailAfterHours"] ?? 0;
  if (!EMAIL_AFTER_HOURS.includes(emailAfterHours as number)) return null;
  try {
    wall(v["timezone"], new Date(0));
  } catch {
    return null;
  }
  return {
    timezone: v["timezone"],
    quietStart: v["quietStart"] as string | null,
    quietEnd: v["quietEnd"] as string | null,
    digestAt: v["digestAt"] as string | null,
    emailAfterHours: emailAfterHours as number,
  };
}

/** When the current quiet period began, or null outside quiet hours. A period may cross midnight. */
export function quietSince(p: InboxPreferences, at: Date): Date | null {
  if (!p.quietStart || !p.quietEnd) return null;
  const now = wall(p.timezone, at).minute;
  const start = minutes(p.quietStart);
  const length = (minutes(p.quietEnd) - start + 1440) % 1440;
  const elapsed = (now - start + 1440) % 1440;
  if (elapsed >= length) return null;
  return new Date(Math.floor(at.getTime() / 60_000) * 60_000 - elapsed * 60_000);
}

/** The local date a digest is owed for, once its time has passed that day. */
export function digestDay(p: InboxPreferences, at: Date): string | null {
  if (!p.digestAt) return null;
  const now = wall(p.timezone, at);
  return now.minute >= minutes(p.digestAt) ? now.date : null;
}
