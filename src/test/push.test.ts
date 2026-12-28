import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPushEndpoint, parseSubscription } from "@/domain/push";

describe("push subscriptions", () => {
  it("only accepts the browser vendors' push services", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-by3p.notify.windows.com/w/?token=x",
    ])
      expect(isPushEndpoint(ok), ok).toBe(true);
    for (const no of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://fcm.googleapis.com.evil.test/x",
      "https://evil.test/fcm.googleapis.com",
      "https://user@fcm.googleapis.com/x",
      "https://127.0.0.1/x",
    ])
      expect(isPushEndpoint(no), no).toBe(false);
  });
  it("requires keys of the right size", () => {
    const endpoint = "https://fcm.googleapis.com/x";
    const keys = { p256dh: "a".repeat(87), auth: "b".repeat(22) };
    expect(parseSubscription({ endpoint, keys })).not.toBeNull();
    expect(parseSubscription({ endpoint, keys: { ...keys, auth: "short" } })).toBeNull();
    expect(parseSubscription({ endpoint })).toBeNull();
  });
  it("keeps the service worker free of anything that could serve stale pages", () => {
    const worker = readFileSync("public/sw.js", "utf8");
    expect(worker).not.toMatch(/addEventListener\(\s*["']fetch["']|onfetch|caches\./);
  });
});
