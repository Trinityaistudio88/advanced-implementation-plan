import { companion, companionClient } from "./companion";
import { knowledge } from "./knowledge";
import { command } from "./command";
import { guardian, revokeSessions } from "./guardian";
import { SQL } from "bun";
import { operations } from "./operations";
import { automation } from "./automation";
import { intelligence } from "./intelligence";
import { conversations } from "./conversations";
import { search } from "./search";
import { workforce } from "./workforce";
import { actions } from "./actions";
import { isHook, studio, webhook } from "./studio";
import { callbackPage } from "./google-oauth";
import { connections } from "./connections";
import { budget } from "./budget";
import { objectives } from "./objectives";
import { commerce } from "./commerce";
import { success } from "./success";
import { capabilities } from "./capabilities";
import { artifacts } from "./artifacts";
import { plugins } from "./plugins";
import { metrics, workerHealth } from "./health";
import { loginLinks } from "./login-links";
import { processActivationDelivery, processRecurringActivation } from "./activation-delivery";
import { recurringLicensing, recurringPrices } from "./recurring";
import { failureRecord, hasUsableBody, sameSecret, unstorableText } from "./request-guard";
import { hashActivationToken } from "../../src/server/activation.server";
import { accessKeys, KEY_SESSION_DAYS } from "./access-keys";
import { keyAdmin } from "./admin";
import { publicSales } from "./public-sales";
import { ownerLink } from "./owner-link";
import { stripeSettings } from "./stripe-settings";

const env = Bun.env;
const db = new SQL({
  hostname: env["DB_HOST"] ?? "database",
  database: env["DB_NAME"] ?? "trinity_one",
  username: env["DB_USER"] ?? "trinity_one_app",
  password: env["DB_PASSWORD"] ?? "",
  port: Number(env["DB_PORT"] ?? 5432),
  max: 8,
});
const appUrl = env["PUBLIC_APP_URL"] ?? "";
const stripeConfig = stripeSettings(env);
const { enabled: stripeEnabled, key: stripeKey, priceIds } = stripeConfig;
const randomToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
async function stripe(path: string, form?: URLSearchParams, idempotency?: string) {
  if (!stripeEnabled) throw new Error("stripe_not_configured");
  const headers: Record<string, string> = {
    authorization: "Bearer " + stripeKey,
    "stripe-version": "2026-12-16.endive",
  };
  if (form) headers["content-type"] = "application/x-www-form-urlencoded";
  if (idempotency) headers["idempotency-key"] = idempotency;
  const res = await fetch("https://api.stripe.com/v1/" + path, {
    method: form ? "POST" : "GET",
    headers,
    body: form ? form.toString() : null,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error("processor_unavailable");
  return await res.json();
}
async function identity(req: Request) {
  const token = req.headers
    .get("cookie")
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("trinity_one_session="))
    ?.slice("trinity_one_session=".length);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const h = await hashActivationToken(token);
  const [row] =
    await db`SELECT c.id AS customer_id,c.email,w.id AS workspace_id,effective_workspace_tier(w.tier,w.license_expires_at) AS tier,w.packs,w.paused,s.id AS session_id
    FROM sessions s JOIN customers c ON c.id=s.customer_id JOIN workspaces w ON w.customer_id=c.id
    WHERE s.hash=${h} AND s.expires_at>now() AND s.revoked_at IS NULL`;
  return row ?? null;
}
const links = loginLinks({
  db,
  url: env["AUTH_DELIVERY_URL"] ?? "",
  secret: env["AUTH_DELIVERY_TOKEN"] ?? "",
  strangersPerHour: Number(env["TRINITY_NEW_SIGNINS_PER_HOUR"]) || 30,
});
const keys = accessKeys({
  db,
  secret: env["TRINITY_ACCESS_KEY_SECRET"] ?? "",
  deliveryUrl: env["AUTH_DELIVERY_URL"] ?? "",
  deliveryToken: env["AUTH_DELIVERY_TOKEN"] ?? "",
  appUrl,
});
const ownerLinked = ownerLink({
  db,
  token: env["TRINITY_OWNER_LINK_TOKEN"] ?? "",
  email: env["TRINITY_OWNER_LINK_EMAIL"] ?? "",
});
// A buyer receives the key when keys are set up, and otherwise the sign-in link as before.
const welcome = keys.deliverable ? keys.deliver : (email: string) => links.invite(email);
function signedIn(session: string, days: number) {
  return new Response(JSON.stringify({ code: "authenticated" }), {
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "set-cookie":
        "trinity_one_session=" +
        session +
        "; Max-Age=" +
        days * 86400 +
        "; Path=/v1; Secure; HttpOnly; SameSite=Strict",
    },
  });
}
const sales = commerce({
  db,
  stripe,
  enabled: stripeEnabled,
  webhookSecret: stripeConfig.webhookSecret,
  livemode: stripeConfig.live,
  priceIds,
  appUrl,
  creditPacks: env["TRINITY_CREDIT_PACK_TEST_ENABLED"] === "true",
  ghlSecret: env["TRINITY_GHL_WEBHOOK_SECRET"] ?? "",
});

// Monthly plans are still test-only, so live sales never run beside them.
const recurringRequested = !stripeConfig.live && env["TRINITY_RECURRING_TEST_ENABLED"] === "true";
const recurring = recurringLicensing({
  db,
  stripe,
  enabled: stripeEnabled && recurringRequested,
  prices: recurringPrices(env["STRIPE_TEST_MONTHLY_PRICE_IDS_JSON"]),
  ghlSecret: env["TRINITY_GHL_WEBHOOK_SECRET"] ?? "",
});
let refreshingSubscriptions = false;
if (recurring.enabled) {
  setInterval(async () => {
    if (refreshingSubscriptions) return;
    refreshingSubscriptions = true;
    try {
      await recurring.refreshDue();
    } catch {
      console.error("recurring_refresh_failed");
    } finally {
      refreshingSubscriptions = false;
    }
  }, 15000);
}

// The existing API has the authorized mail identity; no credentials go to another worker.
// Multiple replicas are safe because each attempt claims a durable DB lease.
let delivering = false;
if (stripeEnabled && (keys.deliverable || links.configured())) {
  setInterval(async () => {
    if (delivering) return;
    delivering = true;
    try {
      await processActivationDelivery(db, welcome);
      if (recurring.enabled) await processRecurringActivation(db, welcome);
    } catch {
      console.error("activation_delivery_tick_failed");
    } finally {
      delivering = false;
    }
  }, 15000);
}

const store = publicSales({
  db,
  checkout: sales.checkout,
  live: stripeConfig.live,
  open:
    stripeEnabled &&
    keys.deliverable &&
    !recurringRequested &&
    ["TRI-ESSENTIAL", "TRI-PRO", "TRI-OMNI"].every((sku) => priceIds[sku]?.startsWith("price_")),
});
const desk = keyAdmin({
  db,
  keys,
  emails: env["TRINITY_ADMIN_EMAILS"] ?? "",
  passphrase: env["TRINITY_ADMIN_PASSPHRASE"] ?? "",
  appUrl,
});

const measured = metrics();

async function handle(req: Request) {
  const url = new URL(req.url),
    path = url.pathname;
  if (path === "/health") {
    await db`SELECT 1`;
    return json("healthy", 200, {
      stripeTestConfigured: stripeEnabled && !stripeConfig.live,
      liveSales: stripeEnabled && stripeConfig.live,
    });
  }
  // For an outside monitor: fails as soon as any background service goes quiet.
  if (path === "/health/workers") {
    const workers = await workerHealth(db);
    const ok = workers.every((w) => w.alive);
    return json(ok ? "healthy" : "worker_stopped", ok ? 200 : 503, { workers });
  }
  if (path === "/metrics") {
    const token = env["TRINITY_METRICS_TOKEN"] ?? "";
    if (token.length < 32 || !sameSecret(req.headers.get("authorization") ?? "", "Bearer " + token))
      return json("not_found", 404);
    return new Response(measured.render(await workerHealth(db)), {
      headers: { "content-type": "text/plain; version=0.0.4", "cache-control": "no-store" },
    });
  }
  if (path === "/v1/webhooks/stripe") return sales.intake(req);
  if (path === "/v1/webhooks/ghl/subscription") return recurring.report(req);
  if (path === "/v1/webhooks/ghl" && req.method === "POST")
    return sales.ghl(req, recurringRequested);
  // Signed machine-to-machine events carry no browser origin.
  if (isHook(path)) return webhook(db, req, path);
  // The owner's own server proves itself with a secret, so it carries no browser origin either.
  const link = await ownerLinked(req, path);
  if (link?.denied) return json(link.denied, 403);
  // This API is designed for a same-origin HTTPS reverse proxy, not cross-origin browser calls.
  if (
    !link &&
    req.method !== "GET" &&
    (!appUrl || req.headers.get("origin") !== new URL(appUrl).origin)
  )
    return json("origin_denied", 403);
  if (!(await hasUsableBody(req))) return json("invalid_request", 400);
  if (path === "/v1/store" && req.method === "GET") return store.status();
  if (path === "/v1/buy" && req.method === "POST") return store.buy(req);
  if (path === "/v1/auth/request" && req.method === "POST") {
    if (!links.configured()) return json("delivery_not_configured", 503);
    const { email: raw } = await req.json();
    const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return json("invalid_email", 400);
    if ((await links.invite(email, true)) === "unavailable")
      return json("delivery_unavailable", 503);
    return json("check_email", 202);
  }
  if (path === "/v1/auth/consume" && req.method === "POST") {
    const { token } = await req.json();
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      return json("invalid_token", 401);
    const h = await hashActivationToken(token),
      session = randomToken(),
      sh = await hashActivationToken(session);
    const result = await db.begin(async (tx) => {
      const [t] =
        await tx`UPDATE login_tokens SET consumed_at=now() WHERE hash=${h} AND consumed_at IS NULL AND expires_at>now() RETURNING email`;
      if (!t) return null;
      const [c] =
        await tx`INSERT INTO customers(email) VALUES(${t.email}) ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id`;
      await tx`INSERT INTO workspaces(customer_id) VALUES(${c.id}) ON CONFLICT(customer_id) DO NOTHING`;
      await tx`INSERT INTO sessions(hash,customer_id,expires_at) VALUES(${sh},${c.id},now()+interval '7 days')`;
      return c;
    });
    if (!result) return json("invalid_token", 401);
    return signedIn(session, 7);
  }
  if (path === "/v1/auth/key" && req.method === "POST") {
    if (!keys.enabled) return json("keys_not_configured", 503);
    const { key } = await req.json();
    const session = randomToken();
    const result = await keys.redeem(key, await hashActivationToken(session));
    if (result !== "authenticated") return json(result, result === "invalid_key" ? 401 : 403);
    return signedIn(session, KEY_SESSION_DAYS);
  }
  if (path === "/v1/actions/oauth/callback" && req.method === "GET") return callbackPage();
  const device = link ? null : await companionClient(db, req, path);
  if (device) return device;
  const who = link?.who ?? (await identity(req));
  if (!who) return json("authentication_required", 401);
  if (path === "/v1/guardian/pause" && req.method === "POST") {
    const { paused } = await req.json();
    if (typeof paused !== "boolean") return json("invalid_pause", 400);
    await db.begin(async (tx) => {
      await tx`UPDATE workspaces SET paused=${paused} WHERE id=${who.workspace_id} AND customer_id=${who.customer_id}`;
      await tx`INSERT INTO audit_events(customer_id,workspace_id,kind) VALUES(${who.customer_id},${who.workspace_id},${paused ? "emergency_paused" : "emergency_resumed"})`;
    });
    return json("ok", 200, { paused });
  }
  if (path === "/v1/auth/logout" && req.method === "POST") {
    await revokeSessions(db, who, who.session_id);
    return new Response(JSON.stringify({ code: "signed_out" }), {
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "set-cookie":
          "trinity_one_session=; Max-Age=0; Path=/v1; Secure; HttpOnly; SameSite=Strict",
      },
    });
  }
  const runtime =
    (await desk(req, who, path)) ??
    (await guardian(db, req, who, path)) ??
    (await companion(db, req, who, path)) ??
    (await knowledge(db, req, who, path)) ??
    (await operations(db, req, who, path)) ??
    (await automation(db, req, who, path)) ??
    (await connections(db, req, who, path)) ??
    (await conversations(db, req, who, path)) ??
    (await search(db, req, who, path)) ??
    (await intelligence(db, req, who, path)) ??
    (await workforce(db, req, who, path)) ??
    (await actions(db, req, who, path)) ??
    (await studio(db, req, who, path)) ??
    (await budget(db, req, who, path)) ??
    (await objectives(db, req, who, path)) ??
    (await command(db, req, who, path)) ??
    (await success(db, req, who, path)) ??
    (await capabilities(db, req, who, path)) ??
    (await artifacts(db, req, who, path)) ??
    (await plugins(db, req, who, path));
  if (runtime) return runtime;
  if (path === "/v1/me" && req.method === "GET")
    return json("ok", 200, {
      workspaceId: who.workspace_id,
      email: who.email,
      tier: who.tier,
      packs: who.packs,
      paused: who.paused,
    });
  if (path === "/v1/checkout" && req.method === "POST")
    return recurringRequested
      ? json("use_ghl_subscription_checkout", 409)
      : sales.checkout(who, await req.json().catch(() => null));
  if (path === "/v1/memory") {
    // Read the body first: a slow client must never hold the workspace row lock or a pool slot.
    const input = req.method === "POST" || req.method === "DELETE" ? await req.json() : {};
    return db.begin(async (tx) => {
      const [w] =
        await tx`SELECT effective_workspace_tier(tier,license_expires_at) AS tier,paused FROM workspaces WHERE id=${who.workspace_id} AND customer_id=${who.customer_id} FOR UPDATE`;
      if (!w?.tier || w.paused) return json("not_authorized", 403);
      await tx`SELECT set_config('trinity.customer_id',${who.customer_id},true),set_config('trinity.workspace_id',${who.workspace_id},true)`;
      if (req.method === "GET") {
        const rows =
          await tx`SELECT id,content,created_at FROM memory_records WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND consent AND NOT sensitive AND workflow_id IS NULL ORDER BY created_at DESC LIMIT 100`;
        return json("ok", 200, { records: rows });
      }
      if (req.method === "POST") {
        const { content, consent, sensitive } = input;
        if (
          typeof content !== "string" ||
          !content.trim() ||
          content.length > 12000 ||
          consent !== true ||
          sensitive === true
        )
          return json("invalid_memory", 400);
        const [row] =
          await tx`INSERT INTO memory_records(customer_id,workspace_id,content,consent) VALUES(${who.customer_id},${who.workspace_id},${content},true) RETURNING id`;
        return json("stored", 201, { id: row.id });
      }
      if (req.method === "DELETE") {
        const { id } = input;
        if (
          typeof id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        )
          return json("invalid_id", 400);
        const [record] =
          await tx`DELETE FROM memory_records WHERE id=${id} AND customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND consent AND NOT sensitive AND workflow_id IS NULL RETURNING id`;
        return record ? json("deleted") : json("not_found", 404);
      }
      return json("method_not_allowed", 405);
    });
  }
  return json("not_found", 404);
}
Bun.serve({
  port: Number(env["PORT"] ?? 8080),
  hostname: "0.0.0.0",
  maxRequestBodySize: 256 * 1024,
  fetch: async (req) => {
    const started = performance.now();
    const response = await handle(req).catch((error) => {
      if (unstorableText(error)) return json("invalid_input", 400);
      const id = crypto.randomUUID();
      console.error(failureRecord(error, req, id));
      return json("request_failed", 503, { requestId: id });
    });
    measured.record(response.status, performance.now() - started);
    return response;
  },
});
