import { runWorkspace } from "./mission-engine";
import { runWorkflows } from "./studio-engine";
import { tenantLoop, workerDatabase } from "./tenant-loop";

const db = workerDatabase(6);
const worker = "mission-" + crypto.randomUUID();

// Workflow steps share this worker: they use the same model gateway and settings.
await tenantLoop(
  db,
  "mission",
  async (who) => (await runWorkspace(db, who, worker)) + (await runWorkflows(db, who, worker)),
  3000,
);
await db.close();
