import { runWorkspace } from "./mission-engine";
import { tenantLoop, workerDatabase } from "./tenant-loop";

const db = workerDatabase(6);
const worker = "mission-" + crypto.randomUUID();

await tenantLoop(db, "mission", (who) => runWorkspace(db, who, worker), 3000);
await db.close();
