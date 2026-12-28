import { SQL } from "bun";
import { processWorkspace } from "./automation";
import { beat } from "./health";
import { emailUnread, mailer } from "./escalation";
const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: Bun.env["DB_NAME"] ?? "trinity_one",
  username: Bun.env["DB_USER"] ?? "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 2,
});
const mail = mailer();
let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});
while (!stopping) {
  await beat(db, "scheduler");
  try {
    // Keyset traversal avoids a fixed first-page starvation problem. Each transaction
    // rechecks active entitlement under lock and RLS scopes every data access.
    let cursor = "00000000-0000-0000-0000-000000000000";
    while (!stopping) {
      const rows =
        await db`SELECT id AS workspace_id,customer_id FROM workspaces WHERE id>${cursor} AND tier IS NOT NULL AND NOT paused ORDER BY id LIMIT 100`;
      if (!rows.length) break;
      for (const who of rows) {
        if (stopping) break;
        try {
          await processWorkspace(db, who);
          if (mail) await emailUnread(db, who, mail);
        } catch {
          console.error("workspace_tick_failed");
        }
      }
      cursor = rows[rows.length - 1].workspace_id;
    }
  } catch {
    console.error("scheduler_scan_failed");
  }
  if (!stopping) await Bun.sleep(15000);
}
await db.close();
