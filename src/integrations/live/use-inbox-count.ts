import { useEffect, useState } from "react";
import type { OperationScope } from "@/domain/live-operations";
import { liveInbox, INBOX_CHANGED } from "@/services";
import { useApp, useLive } from "@/store/store";

/** One shell-level poll. Never retain an unread badge from an earlier scope or a refused request. */
export function useInboxCount() {
  const live = useLive();
  const scope = useApp((s): OperationScope =>
    s.context.mode === "business" ? "business" : "personal",
  );
  const paused = useApp((s) => s.paused);
  const demoCount = useApp((s) => s.notifications.filter((n) => !n.read).length);
  const [value, setValue] = useState<{ scope: OperationScope; count: number } | null>(null);
  useEffect(() => {
    if (!live || paused) {
      setValue(null);
      return;
    }
    let active = true;
    let sequence = 0;
    const refresh = async () => {
      const request = ++sequence;
      try {
        const count = await liveInbox.count(scope);
        if (active && request === sequence) setValue({ scope, count });
      } catch {
        if (active && request === sequence) setValue(null);
      }
    };
    void refresh();
    const poll = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30000);
    window.addEventListener(INBOX_CHANGED, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(poll);
      window.removeEventListener(INBOX_CHANGED, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [live, paused, scope]);
  return live ? (!paused && value?.scope === scope ? value.count : 0) : demoCount;
}
