import { expect, test } from "bun:test";
import type { ActionInput, ToolId } from "../../src/domain/actions/registry";
import { digestOf, runActions } from "./action-engine";
import { scoped } from "./gateway";
import { db, fixture, later, type Who } from "./studio-testkit";

/** Starts a worker process, waits until its work is in flight, then kills it outright. */
async function killMidAction(who: Who) {
  const child = Bun.spawn(
    ["bun", import.meta.dir + "/restart-child.ts", who.customer_id, who.workspace_id],
    { env: process.env, stdout: "pipe", stderr: "inherit" },
  );
  const reader = child.stdout.getReader();
  let seen = "";
  while (!seen.includes("claimed")) {
    const { value, done } = await reader.read();
    if (done) throw new Error("worker exited before claiming");
    seen += new TextDecoder().decode(value);
  }
  child.kill("SIGKILL");
  await child.exited;
}

async function drill(tool: ToolId, risk: number) {
  const who = await fixture();
  const input = { url: "https://example.com/" } as ActionInput;
  await scoped(
    db,
    who,
    async (tx) =>
      tx`INSERT INTO actions(customer_id,workspace_id,request_id,tool,input,risk,digest,status,approved_at)
        VALUES(${who.customer_id},${who.workspace_id},${crypto.randomUUID()},${tool},
        ${JSON.stringify(input)}::text::jsonb,${risk},${digestOf(tool, input)},'queued',now())`,
  );
  await killMidAction(who);
  let calls = 0;
  const survivor = () =>
    runActions(
      db,
      who,
      "survivor",
      {
        vaultKey: "",
        runtimes: [
          {
            tools: [tool],
            health: async () => true,
            execute: async () => (calls++, [{ kind: "text" as const, content: "ok" }]),
            close: async () => {},
          },
        ],
      },
      later(10 * 60_000),
    );
  await survivor();
  await survivor();
  const [row] = await scoped(db, who, async (tx) => tx`SELECT status,attempt FROM actions`);
  return { calls, status: row.status as string };
}

test("a read survives its worker being killed and is done by the next one", async () => {
  const result = await drill("browser.read", 1);
  expect(result.calls).toBe(1);
  expect(result.status).toStartWith("completed");
}, 30_000);

test("a change whose worker was killed is never replayed", async () => {
  expect(await drill("browser.act", 3)).toEqual({ calls: 0, status: "outcome_uncertain" });
}, 30_000);
