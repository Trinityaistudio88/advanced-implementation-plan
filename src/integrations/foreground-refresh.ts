/** Only runs while visible. A single flight and a short focus debounce avoid duplicate reads. */
export function foregroundRefresh(task: () => Promise<void>, intervalMs = 30000) {
  let active = true;
  let running = false;
  let last = -Infinity;
  const refresh = async () => {
    if (!active || document.hidden || running || Date.now() - last < 1500) return;
    running = true;
    last = Date.now();
    try {
      await task();
    } catch {
      // Callers present their own failures; never let a periodic read reject unhandled.
    } finally {
      running = false;
    }
  };
  const trigger = () => void refresh();
  trigger();
  const timer = window.setInterval(trigger, intervalMs);
  window.addEventListener("focus", trigger);
  document.addEventListener("visibilitychange", trigger);
  return () => {
    active = false;
    window.clearInterval(timer);
    window.removeEventListener("focus", trigger);
    document.removeEventListener("visibilitychange", trigger);
  };
}
