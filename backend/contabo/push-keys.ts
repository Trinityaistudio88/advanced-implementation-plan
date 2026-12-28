/** Run once on the server: `bun backend/contabo/push-keys.ts`, then copy the lines into .env. */
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
  "sign",
]);
const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
console.log(`TRINITY_PUSH_VAPID_PUBLIC=${Buffer.from(raw).toString("base64url")}`);
console.log(`TRINITY_PUSH_VAPID_PRIVATE=${jwk.d}`);
console.log("TRINITY_PUSH_SUBJECT=mailto:you@example.com");
export {};
