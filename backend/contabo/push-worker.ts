import { pushPending } from "./push";
import { tenantLoop, workerDatabase } from "./tenant-loop";
import { pushConfig, sender } from "./web-push";

const vapid = pushConfig();
if (!vapid) {
  // Idle rather than crash-loop: push is optional.
  console.info(JSON.stringify({ event: "push_not_configured" }));
  await new Promise<void>((done) => {
    const wait = setInterval(() => {}, 60_000);
    process.on("SIGTERM", () => (clearInterval(wait), done()));
  });
} else {
  const db = workerDatabase(5);
  const send = sender(vapid);
  await tenantLoop(db, "push", (who) => pushPending(db, who, vapid, send), 15_000);
  await db.close();
}
