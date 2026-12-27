import type { ActivityRecord, L, Scope } from "@/domain/types";
import { getState, nowIso, setState, uid } from "@/store/store";

export const b = (en: string, es: string): L => ({ en, es });
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function log(kind: ActivityRecord["kind"], text: L, actor: ActivityRecord["actor"] = "customer", scope?: Scope): void {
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
