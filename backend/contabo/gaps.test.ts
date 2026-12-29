import { expect, test } from "bun:test";
import { analyzeGap } from "../../src/domain/capabilities/registry";
import { registry } from "./capabilities";
import { forgetGap, GAP_LIMIT, listGaps, trackGap } from "./gaps";
import { scoped } from "./gateway";
import { db, fixture, setupStudioEnvironment, type Who } from "./studio-testkit";
import { raiseWarnings } from "./warnings";

setupStudioEnvironment();

const ask = (who: Who, objective: string) =>
  scoped(db, who, async (tx) =>
    trackGap(tx, who, objective, analyzeGap(objective, await registry(tx, who.workspace_id))),
  );
const waiting = (who: Who) => scoped(db, who, async (tx) => [...(await listGaps(tx))]);
const warn = (who: Who) => scoped(db, who, (tx) => raiseWarnings(tx, who, new Date(), true));
const notices = (who: Who) =>
  scoped(
    db,
    who,
    async (tx) => tx`SELECT title FROM workspace_notifications WHERE source_key LIKE 'gap:%'`,
  );

test("a request waits for its connection and is announced once when it becomes possible", async () => {
  const who = await fixture();
  const other = await fixture();
  const objective = "Add a calendar meeting";
  await ask(who, objective);
  await ask(who, objective);
  expect(await waiting(who)).toMatchObject([{ objective, ready: false }]);
  expect(await waiting(other)).toHaveLength(0);
  await warn(who);
  expect(await notices(who)).toHaveLength(0);

  await db`INSERT INTO worker_heartbeats(name,seen_at) VALUES('action',now())
    ON CONFLICT(name) DO UPDATE SET seen_at=now()`;
  const tools = [
    { name: "create_event", description: "Create a calendar event", mode: "write", enabled: true },
  ];
  await scoped(
    db,
    who,
    async (tx) =>
      tx`INSERT INTO mcp_connections(customer_id,workspace_id,name,url,status,tools)
      VALUES(${who.customer_id},${who.workspace_id},'Diary','https://diary.example.com/mcp','ready',
      ${JSON.stringify(tools)}::jsonb)`,
  );
  await warn(who);
  await warn(who);
  expect(await notices(who)).toHaveLength(1);
  expect(await waiting(who)).toMatchObject([{ ready: true }]);

  const [gap] = await waiting(who);
  expect(await scoped(db, other, (tx) => forgetGap(tx, gap.id))).toBe(false);
  expect(await scoped(db, who, (tx) => forgetGap(tx, gap.id))).toBe(true);
  // Nothing is left to wait for, so nothing is stored.
  await ask(who, objective);
  expect(await waiting(who)).toHaveLength(0);
});

test("only the newest requests are kept", async () => {
  const who = await fixture();
  for (let i = 0; i <= GAP_LIMIT; i++) await ask(who, `Make a video number ${i}`);
  const kept = await waiting(who);
  expect(kept).toHaveLength(GAP_LIMIT);
  expect(kept.some((g: { objective: string }) => g.objective.endsWith("number 0"))).toBe(false);
});
