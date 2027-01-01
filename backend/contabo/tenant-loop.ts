import { SQL } from "bun";
import { beat, type WORKERS } from "./health";
import type { OperationIdentity } from "./operations";

const PARALLEL_WORKSPACES = 5;

export const workerDatabase = (max: number) =>
  new SQL({
    hostname: Bun.env["DB_HOST"] ?? "database",
    database: Bun.env["DB_NAME"] ?? "trinity_one",
    username: Bun.env["DB_USER"] ?? "trinity_one_app",
    password: Bun.env["DB_PASSWORD"] ?? "",
    max,
  });

/** Shared worker shell: visits every active tenant, bounded, until asked to stop. */
export async function tenantLoop(
  db: SQL,
  name: (typeof WORKERS)[number],
  tick: (who: OperationIdentity) => Promise<number>,
  idleMs: number,
) {
  let stopping = false;
  process.on("SIGTERM", () => (stopping = true));
  process.on("SIGINT", () => (stopping = true));
  while (!stopping) {
    let done = 0;
    await beat(db, name);
    try {
      let cursor = "00000000-0000-0000-0000-000000000000";
      while (!stopping) {
        const rows = await db`SELECT id AS workspace_id,customer_id FROM workspaces
          WHERE id>${cursor} AND effective_workspace_tier(tier,license_expires_at) IS NOT NULL AND NOT paused ORDER BY id LIMIT 100`;
        if (!rows.length) break;
        // Bounded parallelism so one slow call cannot stall every other tenant.
        for (let i = 0; i < rows.length && !stopping; i += PARALLEL_WORKSPACES)
          await Promise.all(
            rows.slice(i, i + PARALLEL_WORKSPACES).map(async (who: OperationIdentity) => {
              try {
                const count = await tick(who);
                done += count;
              } catch {
                console.error(
                  JSON.stringify({ event: `${name}_tick_failed`, workspace: who.workspace_id }),
                );
              }
            }),
          );
        cursor = rows[rows.length - 1].workspace_id;
      }
      if (done) console.info(JSON.stringify({ event: `${name}_processed`, count: done }));
    } catch {
      console.error(JSON.stringify({ event: `${name}_scan_failed` }));
    }
    if (!stopping && !done) await Bun.sleep(idleMs);
  }
}
