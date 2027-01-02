import { expect, test } from "bun:test";
import { ENTITLEMENTS, ESSENTIAL_ROUTINE_LIMIT, tierIncludes } from "../../src/domain/entitlements";
import type { Tier } from "../../src/domain/types";
import { automation, processWorkspace } from "./automation";
import { db, fixture, setupStudioEnvironment } from "./studio-testkit";

setupStudioEnvironment();

type Who = Awaited<ReturnType<typeof fixture>>;
const start = () => new Date(Date.now() + 3600000);

async function create(who: Who, scope = "personal") {
  const path = "/v1/automation/create";
  const body = {
    requestId: crypto.randomUUID(),
    template: "daily_brief",
    title: "Routine",
    scope,
    cadenceHours: 24,
    startAt: start().toISOString(),
    approved: true,
  };
  const request = new Request("https://unit.test" + path, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return (await automation(db, request, who, path))!.status;
}

const later = () => new Date(Date.now() + 2 * 86400000);

test("Essential gets its limited personal routines and no business ones", async () => {
  const who = await fixture("essential");
  expect(await create(who, "business")).toBe(403);
  for (let i = 0; i < ESSENTIAL_ROUTINE_LIMIT; i++) expect(await create(who)).toBe(201);
  expect(await create(who)).toBe(403);
  expect((await processWorkspace(db, who, later())).runs).toBe(ESSENTIAL_ROUTINE_LIMIT);
});

test("after a downgrade only what Essential includes keeps running", async () => {
  const who = await fixture("pro");
  expect(await create(who, "business")).toBe(201);
  for (let i = 0; i < ESSENTIAL_ROUTINE_LIMIT + 2; i++) expect(await create(who)).toBe(201);
  await db`UPDATE workspaces SET tier='essential' WHERE id=${who.workspace_id}`;
  expect((await processWorkspace(db, who, later())).runs).toBe(ESSENTIAL_ROUTINE_LIMIT);
});

test("without a plan nothing can be scheduled or run", async () => {
  const who = await fixture("pro");
  expect(await create(who)).toBe(201);
  await db`UPDATE workspaces SET tier=NULL WHERE id=${who.workspace_id}`;
  expect(await create(who)).toBe(403);
  expect((await processWorkspace(db, who, later())).runs).toBe(0);
});

test("each plan includes exactly its own features", () => {
  const added = (tier: Tier, below?: Tier) =>
    ENTITLEMENTS.filter(
      (e) => tierIncludes(tier, e.minTier) && !(below && tierIncludes(below, e.minTier)),
    ).map((e) => e.feature);
  expect(added("essential")).toEqual([
    "assistant.core",
    "assistant.voice",
    "provider.connect",
    "memory.basic",
    "workspace.personal",
    "integrations.basic",
    "routines.limited",
    "actions.read",
    "plays.everyday",
  ]);
  expect(added("pro", "essential")).toEqual([
    "learning.advanced",
    "insights.proactive",
    "memory.advanced",
    "automation.builder",
    "workspace.business",
    "integrations.expanded",
    "routines.advanced",
    "workforce.collaboration",
    "plays.business",
    "actions.write",
  ]);
  expect(added("omni", "pro")).toEqual([
    "specialists.advanced",
    "workspace.multiBusiness",
    "ai.routing",
    "orchestration.advanced",
    "autonomy.expanded",
    "business.intelligence",
  ]);
});
