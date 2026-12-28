import { SQL } from "bun";
import { afterAll, beforeAll } from "bun:test";
import type { Definition } from "../../src/domain/workflow/graph";
import { TEMPLATES } from "../../src/domain/workflow/templates";
import { scoped, type Complete } from "./gateway";
import { studio } from "./studio";
import { runWorkflows } from "./studio-engine";

/** Shared fixtures for the Automation Studio integration tests. */
export const db = new SQL({
  hostname: Bun.env["DB_HOST"] ?? "database",
  database: Bun.env["DB_NAME"] ?? "trinity_one",
  username: Bun.env["DB_USER"] ?? "trinity_one_app",
  password: Bun.env["DB_PASSWORD"] ?? "",
  max: 6,
});
const saved = { ...Bun.env };
/**
 * Call once per test file. Hooks registered at import time would belong only to the first
 * file, and the shared pool is left open so later files can keep using it.
 */
export function setupStudioEnvironment() {
  beforeAll(() => {
    Bun.env["TRINITY_BYOK_VAULT_KEY"] = "7".repeat(64);
  });
  afterAll(() => {
    Object.assign(Bun.env, saved);
  });
}

/** Stands in for the model gateway, which has its own tests. */
export let reply: () => Awaited<ReturnType<Complete>>;
export const answer = (next: typeof reply) => {
  reply = next;
};
export let prompts: string[] = [];
export const model: Complete = async (_db, _who, _tier, input) => {
  prompts.push(input.message);
  return reply();
};
export const says = (text: string) => () => ({
  ok: true as const,
  modelId: "m",
  text,
  usage: { input: 3, output: 4, cachedInput: 0 },
});

export async function fixture(tier = "pro") {
  const [c] =
    await db`INSERT INTO customers(email) VALUES(${crypto.randomUUID() + "@test.invalid"}) RETURNING id`;
  const [w] =
    await db`INSERT INTO workspaces(customer_id,tier) VALUES(${c.id},${tier}) RETURNING id`;
  reply = says("a summary");
  prompts = [];
  return { customer_id: c.id as string, workspace_id: w.id as string };
}
export type Who = Awaited<ReturnType<typeof fixture>>;

export async function api(who: Who, path: string, body?: object) {
  const url = "/v1/studio" + path;
  const req = new Request(
    "https://unit.test" + url,
    body ? { method: "POST", body: JSON.stringify(body) } : {},
  );
  const res = (await studio(db, req, who, url, model))!;
  return { status: res.status, body: await res.json() };
}
export async function publish(who: Who, definition: Definition) {
  const created = await api(who, "/workflows", { name: "Flow", definition });
  const published = await api(who, `/workflows/${created.body.id}/publish`, {});
  return { id: created.body.id as string, published };
}
export const runIt = (who: Who, id: string, input: object = {}) =>
  api(who, `/workflows/${id}/run`, { requestId: crypto.randomUUID(), input });
export const tick = (who: Who, at?: Date) => runWorkflows(db, who, "test", model, at);
export const later = (ms: number) => new Date(Date.now() + ms);
export const getRun = async (who: Who, id: string) => (await api(who, `/runs/${id}`)).body;
export const template = (id: string) =>
  structuredClone(TEMPLATES.find((t) => t.id === id)!.definition);
export const inbox = (who: Who) =>
  scoped(
    db,
    who,
    async (tx) => tx`SELECT title,body FROM workspace_notifications ORDER BY created_at`,
  );
