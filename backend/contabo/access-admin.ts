/** Private operator tool: sell by hand, and look up, resend or withdraw an access key.
 *   bun backend/contabo/access-admin.ts sell|upgrade|grant buyer@example.com essential|pro|omni
 *   bun backend/contabo/access-admin.ts end|show|send|revoke buyer@example.com */
import { SQL } from "bun";
import { welcomeMessage } from "../../src/domain/access-key";
import { accessKeys } from "./access-keys";

const env = Bun.env;
const db = new SQL({
  hostname: env["DB_HOST"] ?? "database",
  database: env["DB_NAME"] ?? "trinity_one",
  username: env["DB_USER"] ?? "trinity_one_app",
  password: env["DB_PASSWORD"] ?? "",
  port: Number(env["DB_PORT"] ?? 5432),
  max: 1,
});
const keys = accessKeys({
  db,
  secret: env["TRINITY_ACCESS_KEY_SECRET"] ?? "",
  deliveryUrl: env["AUTH_DELIVERY_URL"] ?? "",
  deliveryToken: env["AUTH_DELIVERY_TOKEN"] ?? "",
  appUrl: env["PUBLIC_APP_URL"] ?? "",
});
const [action, address, plan] = process.argv.slice(2);
const email = (address ?? "").trim().toLowerCase();
const USAGE =
  "usage: access-admin.ts sell|upgrade|grant <email> <plan>, or end|show|send|revoke <email>";
const appUrl = env["PUBLIC_APP_URL"] ?? "";
const tier = plan === "essential" || plan === "pro" || plan === "omni" ? plan : null;

/** The message to paste to the buyer. */
async function welcome() {
  const issued = await keys.issue(email);
  if (!issued) return "no active plan";
  return appUrl.startsWith("https://")
    ? welcomeMessage(issued.tier, issued.key, appUrl)
    : issued.key;
}

async function run(): Promise<string> {
  if (!keys.enabled) return "TRINITY_ACCESS_KEY_SECRET is not set";
  if (!email) return USAGE;
  if (action === "sell" && tier) {
    const done = (await keys.sell(email, tier)).result;
    if (done === "granted") return welcome();
    if (done === "paid_by_processor") return "processor-managed account: reconcile payment";
    return "already has a plan: use upgrade or show";
  }
  if (action === "upgrade" && tier) {
    const done = await keys.manage(email, tier);
    return done === "upgraded" ? welcome() : done;
  }
  if (action === "grant" && tier) return keys.grant(email, tier);
  if (action === "end") return keys.manage(email, null);
  if (action === "show") return (await keys.issue(email))?.key ?? "no active plan";
  if (action === "send") return keys.deliver(email);
  if (action === "revoke") return (await keys.revoke(email)) ? "revoked" : "no key";
  return USAGE;
}
const result = await run();
console.log(result);
await db.close();
