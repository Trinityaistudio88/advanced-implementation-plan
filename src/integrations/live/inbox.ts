import type { ActivitySnapshot, LiveInboxSnapshot } from "@/domain/live-inbox";
import type { OperationScope } from "@/domain/live-operations";
import type { InboxPreferences } from "@/domain/quiet-hours";
import { isLive } from "@/store/store";
import { callApi } from "../api";
export const INBOX_CHANGED = "trinity:inbox-changed";
const path = (scope: OperationScope, suffix = "") =>
  "automation/inbox" + suffix + "?scope=" + scope;
function check() {
  if (!isLive()) throw new Error("authentication_required");
}
function changed() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(INBOX_CHANGED));
}
export const liveInbox = {
  async list(scope: OperationScope): Promise<LiveInboxSnapshot> {
    check();
    const result = (await callApi(path(scope))) as LiveInboxSnapshot;
    // Do not render any notice from an unexpected scope, even if the server were misconfigured.
    return { ...result, notifications: result.notifications.filter((n) => n.scope === scope) };
  },
  async count(scope: OperationScope): Promise<number> {
    check();
    const { unread } = await callApi(path(scope, "/count"));
    return Math.max(0, Number(unread) || 0);
  },
  async read(scope: OperationScope, id: string) {
    check();
    await callApi("automation/inbox/read", { scope, id });
    changed();
  },
  async readAll(scope: OperationScope) {
    check();
    await callApi("automation/inbox/read-all", { scope });
    changed();
  },
  async savePreferences(preferences: InboxPreferences) {
    check();
    await callApi("automation/preferences", preferences);
    changed();
  },
  async activity(scope: OperationScope): Promise<ActivitySnapshot> {
    check();
    return (await callApi("automation/activity?scope=" + scope)) as ActivitySnapshot;
  },
};
