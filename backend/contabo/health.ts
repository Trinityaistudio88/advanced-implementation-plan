import type { SQL } from "bun";
import { pushConfig } from "./web-push";
import { nativePushConfig } from "./native-push";
import { apnsConfig } from "./apns";

export const WORKERS = ["scheduler", "mission", "action", "push"] as const;
/** A cycle can include a slow model or browser call, so silence is judged generously. */
const SILENT_AFTER_MS = 5 * 60_000;

/** A worker says it is alive once per cycle. Failing to say so never stops its work. */
export async function beat(db: SQL, name: (typeof WORKERS)[number]) {
  await db`INSERT INTO worker_heartbeats(name,seen_at) VALUES(${name},now())
    ON CONFLICT(name) DO UPDATE SET seen_at=now()`.catch(() => {});
}

export async function workerHealth(tx: SQL, at = new Date()) {
  const rows = await tx`SELECT name,seen_at FROM worker_heartbeats`;
  // Push is optional: without keys its worker idles on purpose and is not a fault.
  return WORKERS.filter(
    (name) => name !== "push" || pushConfig() || nativePushConfig() || apnsConfig(),
  ).map((name) => {
    const seen = rows.find((r: { name: string }) => r.name === name)?.seen_at as Date | undefined;
    return {
      name,
      seenAt: seen ? new Date(seen).toISOString() : null,
      alive: !!seen && at.getTime() - new Date(seen).getTime() < SILENT_AFTER_MS,
    };
  });
}

/** Process-local request counters in the Prometheus text format. No tenant data. */
export function metrics() {
  const count = new Map<string, number>();
  let seconds = 0;
  let total = 0;
  return {
    record(status: number, ms: number) {
      const family = `${Math.floor(status / 100)}xx`;
      count.set(family, (count.get(family) ?? 0) + 1);
      seconds += ms / 1000;
      total++;
    },
    render(workers: Awaited<ReturnType<typeof workerHealth>>) {
      return [
        "# TYPE trinity_http_requests_total counter",
        ...[...count].map(([f, n]) => `trinity_http_requests_total{status="${f}"} ${n}`),
        "# TYPE trinity_http_request_duration_seconds summary",
        `trinity_http_request_duration_seconds_sum ${seconds.toFixed(3)}`,
        `trinity_http_request_duration_seconds_count ${total}`,
        "# TYPE trinity_worker_alive gauge",
        ...workers.map((w) => `trinity_worker_alive{worker="${w.name}"} ${w.alive ? 1 : 0}`),
        "",
      ].join("\n");
    },
  };
}
