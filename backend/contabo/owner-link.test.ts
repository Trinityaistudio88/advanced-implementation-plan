import { afterAll, beforeAll, expect, test } from "bun:test";
import { db, fixture, setupStudioEnvironment, type Who } from "./studio-testkit";

setupStudioEnvironment();

const TOKEN = "ab".repeat(32);
const CONVERSATION = "11111111-1111-4111-8111-111111111111";
const children: Bun.Subprocess[] = [];
let owner: Who;
let stranger: Who;
let email: string;

/** Runs the real server, so the checks in front of every route are part of the test. */
async function server(extra: Record<string, string>) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  children.push(
    Bun.spawn(["bun", import.meta.dir + "/server.ts"], {
      env: {
        ...process.env,
        TRINITY_INFERENCE_URL: "",
        PUBLIC_APP_URL: "https://app.invalid",
        ...extra,
        PORT: String(port),
      },
      stdout: "ignore",
      stderr: "ignore",
    }),
  );
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(base + "/health").then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await Bun.sleep(50);
  }
  return async (method: string, path: string, body?: object, token = TOKEN) => {
    const res = await fetch(base + path, {
      method,
      headers: { authorization: "Bearer " + token },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json() };
  };
}
let call: Awaited<ReturnType<typeof server>>;

beforeAll(async () => {
  owner = await fixture("omni");
  stranger = await fixture("omni");
  const [c] = await db`SELECT email FROM customers WHERE id=${owner.customer_id}`;
  email = c.email;
  call = await server({ TRINITY_OWNER_LINK_TOKEN: TOKEN, TRINITY_OWNER_LINK_EMAIL: email });
});
afterAll(() => children.forEach((c) => c.kill()));

test("the link reads the owner's own workspace without a browser session", async () => {
  const me = await call("GET", "/v1/me");
  expect(me.status).toBe(200);
  expect(me.body).toMatchObject({ workspaceId: owner.workspace_id, tier: "omni" });
  expect(me.body.workspaceId).not.toBe(stranger.workspace_id);
});

test("a message is stored for the owner, and deleted, without a browser origin", async () => {
  const sent = await call("POST", "/v1/conversations/send", {
    requestId: crypto.randomUUID(),
    conversationId: CONVERSATION,
    scope: "personal",
    prompt: "Hello",
  });
  // No model is configured here, so the turn is kept and honestly reported as unanswered.
  expect(sent.status).toBe(403);
  expect(sent.body.code).toBe("model_not_authorized");
  const one = await call("GET", `/v1/conversations?id=${CONVERSATION}&scope=personal`);
  expect(one.body.conversation.turns).toMatchObject([{ question: "Hello", answer: null }]);
  const gone = await call("DELETE", "/v1/conversations", { id: CONVERSATION, scope: "personal" });
  expect(gone.body.code).toBe("deleted");
});

test("the link reaches nothing beyond chat and status", async () => {
  for (const [method, path] of [
    ["GET", "/v1/memory"],
    ["POST", "/v1/guardian/pause"],
    ["GET", "/v1/connections"],
    ["POST", "/v1/auth/logout"],
    ["POST", "/v1/intelligence/chat"],
    ["POST", "/v1/checkout"],
    ["POST", "/v1/auth/key"],
  ] as const) {
    const res = await call(method, path, method === "POST" ? {} : undefined);
    expect([path, res.status, res.body.code]).toEqual([path, 403, "owner_link_denied"]);
  }
});

test("a wrong token is treated like any visitor", async () => {
  expect((await call("GET", "/v1/me", undefined, "cd".repeat(32))).status).toBe(401);
  const write = await call("DELETE", "/v1/conversations", {}, "cd".repeat(32));
  expect(write.body.code).toBe("origin_denied");
});

test("the link is off unless both a strong token and an address are set", async () => {
  const servers = await Promise.all([
    server({ TRINITY_OWNER_LINK_TOKEN: "", TRINITY_OWNER_LINK_EMAIL: email }),
    server({ TRINITY_OWNER_LINK_TOKEN: TOKEN, TRINITY_OWNER_LINK_EMAIL: "" }),
    server({ TRINITY_OWNER_LINK_TOKEN: "short", TRINITY_OWNER_LINK_EMAIL: email }),
  ]);
  expect((await servers[0]!("GET", "/v1/me")).status).toBe(401);
  expect((await servers[1]!("GET", "/v1/me")).status).toBe(401);
  expect((await servers[2]!("GET", "/v1/me", undefined, "short")).status).toBe(401);
});

test("an address without an account gets nothing and no account is created", async () => {
  const missing = crypto.randomUUID() + "@test.invalid";
  const ask = await server({ TRINITY_OWNER_LINK_TOKEN: TOKEN, TRINITY_OWNER_LINK_EMAIL: missing });
  const res = await ask("GET", "/v1/me");
  expect([res.status, res.body.code]).toEqual([403, "owner_link_no_account"]);
  expect(await db`SELECT 1 FROM customers WHERE email=${missing}`).toHaveLength(0);
});
