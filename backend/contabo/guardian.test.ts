import { expect, test } from "bun:test";
import { guardian, revokeSessions } from "./guardian";
import { db, fixture } from "./studio-testkit";
import type { OperationIdentity } from "./operations";
import { scoped } from "./gateway";

async function session(who: OperationIdentity) {
  const hash = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
  const [row] = await db`INSERT INTO sessions(hash,customer_id,expires_at)
      VALUES(${hash},${who.customer_id},now()+interval '7 days') RETURNING id`;
  return { ...who, session_id: row.id as string };
}

test("session listing and remote revocation are tenant scoped and never reveal credential hashes", async () => {
  const a = await fixture(),
    b = await fixture();
  const current = await session(a),
    other = await session(a),
    foreign = await session(b);
  const path = "/v1/guardian/sessions";
  const list = await guardian(db, new Request("https://test.invalid" + path), current, path);
  const data = await list!.json();
  expect(data.sessions).toHaveLength(2);
  expect(data.sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
  expect(JSON.stringify(data)).not.toContain("hash");
  expect(JSON.stringify(data)).not.toContain(foreign.session_id);
  expect(await revokeSessions(db, current, foreign.session_id)).toBe(0);
  await scoped(db, current, async (tx) => {
    await tx`INSERT INTO push_subscriptions(id,customer_id,workspace_id,endpoint_hash,nonce,ciphertext,session_id)
      VALUES(${crypto.randomUUID()},${a.customer_id},${a.workspace_id},'test-hash','test','test',${other.session_id})`;
  });
  expect(await revokeSessions(db, current, "others")).toBe(1);
  expect(await revokeSessions(db, current, "others")).toBe(0);
  expect(await revokeSessions(db, other, current.session_id)).toBeNull();
  expect(
    await scoped(db, current, async (tx) => tx`SELECT id FROM push_subscriptions`),
  ).toHaveLength(0);
  expect(
    (await db`SELECT revoked_at FROM sessions WHERE id=${foreign.session_id}`)[0]?.revoked_at,
  ).toBeNull();
  expect(await revokeSessions(db, current, current.session_id)).toBe(1);
  expect(await revokeSessions(db, current, "others")).toBeNull();
});
