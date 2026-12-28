import { SQL } from "bun";
import { runWorkspace } from "./mission-engine";

const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: Bun.env["DB_NAME"] ?? "trinity_one",
  username: Bun.env["DB_USER"] ?? "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 6,
});
const worker = "mission-" + crypto.randomUUID();
const PARALLEL_WORKSPACES = 5;
let stopping = false;
process.on("SIGTERM", () => (stopping = true));
process.on("SIGINT", () => (stopping = true));

while (!stopping) {
  let claimed = 0;
  try {
    let cursor = "00000000-0000-0000-0000-000000000000";
    while (!stopping) {
      const rows = await db`SELECT id AS workspace_id,customer_id FROM workspaces
        WHERE id>${cursor} AND tier IS NOT NULL AND NOT paused ORDER BY id LIMIT 100`;
      if (!rows.length) break;
      // Bounded parallelism so one slow model call cannot stall every other tenant.
      for (let i = 0; i < rows.length && !stopping; i += PARALLEL_WORKSPACES)
        await Promise.all(
          rows
            .slice(i, i + PARALLEL_WORKSPACES)
            .map(async (who: { workspace_id: string; customer_id: string }) => {
              try {
                const count = await runWorkspace(db, who, worker);
                claimed += count;
              } catch {
                console.error(
                  JSON.stringify({ event: "workspace_tick_failed", workspace: who.workspace_id }),
                );
              }
            }),
        );
      cursor = rows[rows.length - 1].workspace_id;
    }
    if (claimed) console.info(JSON.stringify({ event: "tasks_processed", count: claimed }));
  } catch {
    console.error(JSON.stringify({ event: "mission_scan_failed" }));
  }
  if (!stopping && !claimed) await Bun.sleep(3000);
}
await db.close();
