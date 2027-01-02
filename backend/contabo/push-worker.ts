import { pushPending } from "./push";
import { apnsCredentials, apnsSender } from "./apns";
import { fcmCredentials, fcmSender, nativePushPending } from "./native-push";
import { tenantLoop, workerDatabase } from "./tenant-loop";
import { pushConfig, sender } from "./web-push";

const vapid = pushConfig();
const fcm = fcmCredentials();
const apns = apnsCredentials();
if (!vapid && !fcm && !apns) {
  // Idle rather than crash-loop: push is optional.
  console.info(JSON.stringify({ event: "push_not_configured" }));
  await new Promise<void>((done) => {
    const wait = setInterval(() => {}, 60_000);
    process.on("SIGTERM", () => (clearInterval(wait), done()));
  });
} else {
  const db = workerDatabase(5);
  const send = vapid ? sender(vapid) : null;
  const native = fcm ? fcmSender(fcm) : null;
  const apple = apns ? apnsSender(apns) : null;
  await tenantLoop(
    db,
    "push",
    async (who) => {
      const webCount = vapid && send ? await pushPending(db, who, vapid, send) : 0;
      const nativeCount = fcm && native ? await nativePushPending(db, who, fcm, native) : 0;
      const appleCount = apns && apple ? await nativePushPending(db, who, apns, apple) : 0;
      return webCount + nativeCount + appleCount;
    },
    15_000,
  );
  await db.close();
}
