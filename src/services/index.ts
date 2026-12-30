import type { Services } from "./contracts";
import { demoServices } from "./demo";
import { liveServices } from "@/integrations/live/adapter";
import { isLive } from "@/store/store";

/**
 * The one place where the adapter set is chosen: the live adapter once a backend session
 * is confirmed, the demonstration adapter otherwise.
 */
export const services = new Proxy(demoServices, {
  get: (_, key: keyof Services) => (isLive() ? liveServices : demoServices)[key],
}) as Services;
export type { Services, Result } from "./contracts";

export { liveOperations } from "@/integrations/live/operations";

export { liveInbox, INBOX_CHANGED } from "@/integrations/live/inbox";

export { requestLivePause } from "@/integrations/live/safety";
