import { runActions } from "./action-engine";
import { vaultConfig } from "./connections";
import { googleApp } from "./google-oauth";
import { appRuntime } from "./runtimes/apps";
import { syncConnections } from "./mcp-sync";
import { createEgress } from "./runtimes/egress";
import { mcpRuntime } from "./runtimes/mcp";
import { remoteBrowser } from "./runtimes/remote-browser";
import { tenantLoop, workerDatabase } from "./tenant-loop";

const db = workerDatabase(4);
const egress = await createEgress();
const mcp = mcpRuntime({ proxy: egress.url });
const browser = remoteBrowser(
  Bun.env["TRINITY_BROWSER_URL"] ?? "http://browser:8090",
  Bun.env["TRINITY_BROWSER_TOKEN"] ?? "",
);
const vaultKey = vaultConfig()?.raw;
const apps = appRuntime({ proxy: egress.url, google: googleApp() });
const options = { runtimes: [browser, mcp, apps], ...(vaultKey ? { vaultKey } : {}) };
const worker = "action-" + crypto.randomUUID();

await tenantLoop(
  db,
  "action",
  async (who) => {
    await syncConnections(db, who, mcp, vaultKey);
    return (await runActions(db, who, worker, options)) ? 1 : 0;
  },
  1500,
);
await browser.close();
await egress.close();
await db.close();
