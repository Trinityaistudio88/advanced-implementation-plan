/**
 * Read-only load check. Run against a commissioned server or a local one:
 *   LOAD_URL=https://api.example LOAD_SESSION=<session cookie value> bun backend/contabo/loadtest.ts
 * Exits non-zero when any request fails or the 95th percentile passes LOAD_P95_MS (500).
 */
export {};

const base = Bun.env["LOAD_URL"];
if (!base) throw new Error("LOAD_URL is required");
const session = Bun.env["LOAD_SESSION"];
const concurrency = Number(Bun.env["LOAD_CONCURRENCY"] ?? 20);
const total = Number(Bun.env["LOAD_REQUESTS"] ?? 500);
const budget = Number(Bun.env["LOAD_P95_MS"] ?? 500);
const paths = session
  ? ["/health", "/v1/me", "/v1/command", "/v1/objectives", "/v1/studio", "/v1/success"]
  : ["/health"];

let failed = 0;
for (const path of paths) {
  const times: number[] = [];
  const statuses = new Map<number, number>();
  let left = total;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (left-- > 0) {
        const at = performance.now();
        const status = await fetch(new URL(path, base), {
          headers: session ? { cookie: "trinity_one_session=" + session } : {},
          signal: AbortSignal.timeout(30_000),
        }).then(
          async (r) => (await r.arrayBuffer(), r.status),
          () => 0,
        );
        times.push(performance.now() - at);
        statuses.set(status, (statuses.get(status) ?? 0) + 1);
      }
    }),
  );
  times.sort((a, b) => a - b);
  const pct = (p: number) => times[Math.min(times.length - 1, Math.floor(times.length * p))]!;
  const bad = total - (statuses.get(200) ?? 0);
  if (bad || pct(0.95) > budget) failed++;
  console.log(
    JSON.stringify({
      path,
      rps: Math.round(total / ((performance.now() - started) / 1000)),
      p50: Math.round(pct(0.5)),
      p95: Math.round(pct(0.95)),
      p99: Math.round(pct(0.99)),
      statuses: Object.fromEntries(statuses),
    }),
  );
}
process.exit(failed ? 1 : 0);
