/**
 * Commissioning check: docker compose run --rm api bun backend/contabo/preflight.ts
 * Prints what is missing and never prints a setting's value. Exits 1 on a required failure.
 */
import { marketplace } from "./marketplace";
import { parseTrust } from "./plugin-provenance";
import { workerHealth } from "./health";
import { workerDatabase } from "./tenant-loop";
import { inferenceConfiguration } from "./gateway";
import { vaultConfig } from "./connections";
import { priceFor } from "./budget";
import { apnsConfig } from "./apns";
import { recurringPrices } from "./recurring";

export interface Check {
  name: string;
  ok: boolean;
  required: boolean;
}

export function settingChecks(env: Record<string, string | undefined>): Check[] {
  const has = (...keys: string[]) => keys.every((k) => !!env[k]);
  const https = (key: string) => !!env[key]?.startsWith("https://");
  const check = (name: string, ok: boolean, required = false) => ({ name, ok, required });
  const gateway = inferenceConfiguration(env);
  const vault = vaultConfig(env);
  const gatewayRequested = !!(
    env["TRINITY_INFERENCE_URL"] ||
    env["TRINITY_INFERENCE_TOKEN"] ||
    env["TRINITY_INFERENCE_MODEL"] ||
    env["TRINITY_INFERENCE_MODELS_JSON"]
  );
  const modelIds = [
    ...(gateway?.models ?? []),
    ...Object.entries(vault?.models ?? {}).flatMap(([provider, models]) =>
      models.map((model) => "byok/" + provider + "/" + model),
    ),
  ];
  return [
    check("app_address", https("PUBLIC_APP_URL"), true),
    check("sign_in_email", https("AUTH_DELIVERY_URL") && has("AUTH_DELIVERY_TOKEN"), true),
    check("access_keys", (env["TRINITY_ACCESS_KEY_SECRET"]?.length ?? 0) >= 32, false),
    check("secret_vault", /^[0-9a-f]{64}$/i.test(env["TRINITY_BYOK_VAULT_KEY"] ?? ""), true),
    check("stripe_test", has("STRIPE_TEST_SECRET", "STRIPE_TEST_WEBHOOK_SECRET")),
    check("stripe_prices", has("STRIPE_TEST_PRICE_IDS_JSON")),
    check(
      "live_sales_configuration",
      /^(rk|sk)_live_/.test(env["STRIPE_LIVE_SECRET"] ?? "") &&
        has("STRIPE_LIVE_WEBHOOK_SECRET", "STRIPE_LIVE_PRICE_IDS_JSON"),
      env["TRINITY_LIVE_SALES"] === "true",
    ),
    check(
      "recurring_test_configuration",
      !!recurringPrices(env["STRIPE_TEST_MONTHLY_PRICE_IDS_JSON"]) &&
        /^(rk|sk)_test_/.test(env["STRIPE_TEST_SECRET"] ?? "") &&
        (env["TRINITY_GHL_WEBHOOK_SECRET"]?.length ?? 0) >= 32,
      env["TRINITY_RECURRING_TEST_ENABLED"] === "true",
    ),
    check("gateway_configuration", !!gateway, gatewayRequested),
    check("managed_ai_has_a_model", !!gateway, env["TRINITY_MANAGED_AI"] === "true"),
    check("provider_vault_configuration", !!vault, !!env["TRINITY_BYOK_VAULT_KEY"]),
    check("model_catalog_configured", modelIds.length > 0),
    check(
      "model_prices_for_money_limits",
      modelIds.length > 0 &&
        modelIds.every((model) => priceFor(model, env["TRINITY_MODEL_PRICES_JSON"]) !== null),
      modelIds.length > 0,
    ),
    check(
      "plugin_trust_configuration",
      !!parseTrust(env["TRINITY_PLUGIN_TRUST_JSON"] as string | undefined),
      true,
    ),
    check(
      "publisher_catalog_configuration",
      marketplace(env["TRINITY_PLUGIN_CATALOG_JSON"] ?? "", env["TRINITY_PLUGIN_TRUST_JSON"] ?? "")
        .valid,
      true,
    ),
    check("push", has("TRINITY_PUSH_VAPID_PUBLIC", "TRINITY_PUSH_VAPID_PRIVATE")),
    check("apns_sandbox_config", !!apnsConfig(env), env["TRINITY_APNS_SANDBOX_ENABLED"] === "true"),
    check("notice_email", https("NOTIFY_DELIVERY_URL") && has("NOTIFY_DELIVERY_TOKEN")),
    check("metrics", (env["TRINITY_METRICS_TOKEN"]?.length ?? 0) >= 32),
    check("ghl_sales", has("TRINITY_GHL_WEBHOOK_SECRET")),
    check("support_email", has("TRINITY_SUPPORT_EMAIL")),
  ];
}

/** An evidence envelope, not a certification: no hostnames, credentials or tenant data. */
export function commissioningReport(checks: Check[], at = new Date()) {
  return {
    format: "trinity.commissioning/1",
    observedAt: at.toISOString(),
    scope: "configuration_and_database_only",
    readyForAuthorizedSmokeTests:
      checks.filter((c) => c.required).length > 0 && checks.every((c) => !c.required || c.ok),
    checks: checks.map(({ name, ok, required }) => ({ name, ok, required })),
    liveProviderCallsVerified: false,
    livePurchasesVerified: false,
    physicalDevicesVerified: false,
  };
}

if (import.meta.main) {
  const checks = settingChecks(Bun.env);
  const db = workerDatabase(1);
  try {
    // Fails when a schema file has not been applied since the last update.
    await db`SELECT emailed_at FROM workspace_notifications LIMIT 0`;
    await db`SELECT days_before FROM objective_workflows LIMIT 0`;
    await db`SELECT 1 FROM ghl_sales LIMIT 0`;
    await db`SELECT order_id,state,attempts,lease_until FROM activation_deliveries LIMIT 0`;
    await db`SELECT subscription_id,state,next_check_at FROM recurring_licenses LIMIT 0`;
    await db`SELECT subscription_id,state,attempts FROM recurring_activation_deliveries LIMIT 0`;
    await db`SELECT effective_workspace_tier(tier,license_expires_at) FROM workspaces LIMIT 0`;
    await db`SELECT id FROM sessions LIMIT 0`;
    await db`SELECT 1 FROM workflow_gaps LIMIT 0`;
    await db`SELECT metadata_status,metadata_check_id FROM provider_connections LIMIT 0`;
    await db`SELECT id,credential_hash,chat_access,brief_access,push_ciphertext FROM companion_devices LIMIT 0`;
    await db`SELECT id,status,image_data,image_expires_at,native_push_claimed_at FROM companion_requests LIMIT 0`;
    await db`SELECT id,source_id,target_id FROM knowledge_relations LIMIT 0`;
    const [companionSecurity] =
      await db`SELECT count(*)::int AS secured FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('companion_devices','companion_requests','knowledge_relations') AND relrowsecurity AND relforcerowsecurity AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=pg_class.oid AND p.polname='tenant_scope' AND p.polqual IS NOT NULL AND p.polwithcheck IS NOT NULL)`;
    checks.push({
      name: "companion_knowledge_tenant_policies",
      ok: companionSecurity.secured === 3,
      required: true,
    });
    await db`SELECT id,scope FROM chat_conversations LIMIT 0`;
    await db`SELECT request_id,status FROM chat_turns LIMIT 0`;
    const [chatSecurity] = await db`SELECT count(*)::int AS secured FROM pg_class
      WHERE relnamespace='public'::regnamespace AND relname IN ('chat_conversations','chat_turns')
      AND relrowsecurity AND relforcerowsecurity
      AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=pg_class.oid AND p.polname='tenant_scope'
        AND p.polqual IS NOT NULL AND p.polwithcheck IS NOT NULL)`;
    checks.push({
      name: "conversation_tenant_policies",
      ok: chatSecurity.secured === 2,
      required: true,
    });
    checks.push({ name: "database_schema", ok: true, required: true });
    for (const w of await workerHealth(db))
      checks.push({ name: "worker_" + w.name, ok: w.alive, required: true });
  } catch {
    checks.push({ name: "database_schema", ok: false, required: true });
  }
  await db.close();
  if (Bun.argv.includes("--json"))
    console.info(JSON.stringify(commissioningReport(checks), null, 2));
  else
    for (const c of checks)
      console.info(`${c.ok ? "ok     " : c.required ? "MISSING" : "off    "} ${c.name}`);
  process.exit(checks.some((c) => c.required && !c.ok) ? 1 : 0);
}
