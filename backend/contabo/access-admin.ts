/** Private operator tool: look up, resend or withdraw a customer's access key.
 *   bun backend/contabo/access-admin.ts show|send|revoke buyer@example.com
 *   bun backend/contabo/access-admin.ts grant you@example.com essential|pro|omni */
import { SQL } from "bun";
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
let result: string;
if (!keys.enabled) result = "TRINITY_ACCESS_KEY_SECRET is not set";
else if (!email) result = "usage: access-admin.ts show|send|revoke|grant <email> [plan]";
else if (action === "grant")
  result =
    plan === "essential" || plan === "pro" || plan === "omni"
      ? await keys.grant(email, plan)
      : "usage: access-admin.ts grant <email> essential|pro|omni";
else if (action === "show") result = (await keys.issue(email))?.key ?? "no active plan";
else if (action === "send") result = await keys.deliver(email);
else if (action === "revoke") result = (await keys.revoke(email)) ? "revoked" : "no key";
else result = "usage: access-admin.ts show|send|revoke|grant <email> [plan]";
console.log(result);
await db.close();
