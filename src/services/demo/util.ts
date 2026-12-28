import type { ActivityRecord, L, Scope } from "@/domain/types";
import { getState, nowIso, setState, uid } from "@/store/store";

export const b = (en: string, es: string): L => ({ en, es });
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function log(
  kind: ActivityRecord["kind"],
  text: L,
  actor: ActivityRecord["actor"] = "customer",
  scope?: Scope,
): void {
  const s = getState();
  const record: ActivityRecord = {
    id: uid("ac"),
    kind,
    text,
    actor,
    at: nowIso(),
    scope: scope ?? "personal",
  };
  setState({ activity: [record, ...s.activity].slice(0, 200) });
}

export const PAUSED_ERROR = "paused";
export const LOCKED_ERROR = "locked";

export const ok = <T>(value: T) => ({ ok: true as const, value });
export const fail = (error: string) => ({ ok: false as const, error });
export const done = ok(undefined);

export function patchList<T extends { id: string }>(
  list: T[],
  id: string,
  patch: (x: T) => T,
): T[] {
  return list.map((x) => (x.id === id ? patch(x) : x));
}
