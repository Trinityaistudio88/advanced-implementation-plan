import { browserRuntime } from "./browser";
import { createEgress } from "./egress";
import { browserService } from "./remote-browser";

const token = Bun.env["TRINITY_BROWSER_TOKEN"] ?? "";
if (token.length < 32) throw new Error("TRINITY_BROWSER_TOKEN must be at least 32 characters");
const egress = await createEgress();
const runtime = browserRuntime({ proxy: egress.url });
const server = Bun.serve({ port: 8090, idleTimeout: 120, fetch: browserService(runtime, token) });
process.on("SIGTERM", async () => {
  await server.stop(true);
  await runtime.close();
  await egress.close();
  process.exit(0);
});
