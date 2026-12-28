// Operator report: docker compose run --rm api bun backend/contabo/reconcile.ts
import { reconcileSales } from "./commerce";
import { workerDatabase } from "./tenant-loop";

const db = workerDatabase(1);
console.info(JSON.stringify(await reconcileSales(db), null, 2));
await db.close();
