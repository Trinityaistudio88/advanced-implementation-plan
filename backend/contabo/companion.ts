import { companionText } from "../../src/domain/companion-text";
import { validImage } from "../../src/domain/media";
import type { SQL } from "bun";
import { hashActivationToken } from "../../src/server/activation.server";
import { scoped } from "./gateway";
import { lockWorkspace } from "./studio-policy";
import type { OperationIdentity } from "./operations";
import { conversations } from "./conversations";
import {
  clearNativePush,
  nativePushConfig,
  registerNativePush,
  scrubNativePush,
} from "./native-push";
import { intelligence } from "./intelligence";
import { apnsConfig } from "./apns";
import { personalBrief, briefNotification } from "./personal-brief";

const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const secret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const token = (who: OperationIdentity, id: string, value: string) =>
  [who.customer_id, who.workspace_id, id, value].join(".");
function parseToken(value: unknown) {
  if (typeof value !== "string" || value.length > 180) return null;
  const [customer_id, workspace_id, id, credential, ...rest] = value.split(".");
  if (
    rest.length ||
    !uuid(customer_id) ||
    !uuid(workspace_id) ||
    !uuid(id) ||
    typeof credential !== "string" ||
    !/^[a-f0-9]{64}$/.test(credential)
  )
    return null;
  return { who: { customer_id, workspace_id }, id, credential };
}
export function companionPayload(kind: unknown, value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 2000) return null;
  if (kind === "note" || kind === "visual") return companionText(value).trim() || null;
  if (kind !== "link") return null;
  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      Array.from(value).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
    )
      return null;
    return url.href.length <= 2000 ? url.href : null;
  } catch {
    return null;
  }
}
/** Workspace-scoped retention sweep. Called by scheduler even when paused or unlicensed. */
export async function scrubCompanion(tx: SQL) {
  await scrubNativePush(tx);
  await tx`UPDATE companion_requests r SET payload='[redacted]',image_data=NULL,image_expires_at=NULL
    WHERE (r.payload<>'[redacted]' OR r.image_data IS NOT NULL)
      AND (r.status IN ('cancelled','declined') OR (r.status='accepted' AND r.image_data IS NULL) OR r.expires_at<=now() AND r.status='pending'
        OR r.image_expires_at<=now()
        OR EXISTS(SELECT 1 FROM companion_devices d JOIN sessions s ON s.id=d.session_id
          WHERE d.id=r.device_id AND (d.revoked_at IS NOT NULL OR d.expires_at<=now() OR s.revoked_at IS NOT NULL OR s.expires_at<=now())))`;
}

/** Owner management, including revocation during pause. Credentials never appear in lists. */
export async function companion(db: SQL, req: Request, who: OperationIdentity, path: string) {
  if (!path.startsWith("/v1/companion/owner")) return null;
  const body = req.method === "POST" ? await req.json().catch(() => null) : {};
  return scoped(db, who, async (tx) => {
    const w = await lockWorkspace(tx, who);
    if (!w) return json("not_authorized", 403);
    await scrubCompanion(tx);
    if (path === "/v1/companion/owner" && req.method === "GET") {
      const devices =
        await tx`SELECT d.id,d.label,d.platform,d.paired_at,d.last_seen_at,d.revoked_at,d.expires_at,d.chat_access,d.brief_access,
        (d.revoked_at IS NULL AND d.expires_at>now() AND s.revoked_at IS NULL AND s.expires_at>now()) AS active
        FROM companion_devices d JOIN sessions s ON s.id=d.session_id ORDER BY d.created_at DESC LIMIT 50`;
      const requests =
        await tx`SELECT id,device_id,kind,CASE WHEN status='pending' AND expires_at<=now() THEN 'expired' ELSE status END AS status,created_at,decided_at,(image_data IS NOT NULL AND image_expires_at>now()) AS image_available FROM companion_requests ORDER BY created_at DESC LIMIT 50`;
      return json("ok", 200, { devices, requests });
    }
    if (req.method !== "POST") return json("method_not_allowed", 405);
    if (path === "/v1/companion/owner/emergency-stop") {
      if (body?.confirm !== true) return json("confirmation_required", 400);
      // Serialized against pairing, polling, sending and decisions by the workspace lock.
      // Do not revoke account sessions or affect any other workspace.
      const [devices] = await tx`WITH changed AS (
        UPDATE companion_devices SET revoked_at=now()
        WHERE revoked_at IS NULL RETURNING id
      ) SELECT count(*)::int AS n FROM changed`;
      const [requests] = await tx`WITH changed AS (
        UPDATE companion_requests SET status='cancelled',decided_at=now(),payload='[redacted]'
        WHERE status='pending' RETURNING id
      ) SELECT count(*)::int AS n FROM changed`;
      await scrubCompanion(tx);
      return json("stopped", 200, { revoked: devices.n, cancelled: requests.n });
    }
    if (path === "/v1/companion/owner/revoke" && uuid(body?.id)) {
      const [r] =
        await tx`UPDATE companion_devices SET revoked_at=now() WHERE id=${body.id} AND revoked_at IS NULL RETURNING id`;
      if (!r) return json("not_found", 404);
      await tx`UPDATE companion_requests SET status='cancelled',decided_at=now(),payload='[redacted]' WHERE device_id=${body.id} AND status='pending'`;
      await scrubCompanion(tx);
      return json("revoked");
    }
    if (path === "/v1/companion/owner/cancel" && uuid(body?.id)) {
      const [r] =
        await tx`UPDATE companion_requests SET status='cancelled',decided_at=now(),payload='[redacted]' WHERE id=${body.id} AND status='pending' RETURNING id`;
      return r ? json("cancelled") : json("not_found", 404);
    }
    if (!w.tier || w.paused) return json("not_authorized", 403);
    if (path === "/v1/companion/owner/pair") {
      const label = typeof body?.label === "string" ? body.label.trim() : "";
      if (!label || label.length > 80 || body?.consent !== true || !uuid(who.session_id))
        return json("invalid_pairing", 400);
      const [s] =
        await tx`SELECT id FROM sessions WHERE id=${who.session_id} AND customer_id=${who.customer_id} AND revoked_at IS NULL AND expires_at>now()`;
      if (!s) return json("not_authorized", 403);
      const [quota] =
        await tx`SELECT count(*)::int AS n FROM companion_devices WHERE created_at>now()-interval '1 day'`;
      if (quota.n >= 20) return json("pairing_limit", 429);
      const value = secret(),
        hashed = await hashActivationToken(value);
      const [d] =
        await tx`INSERT INTO companion_devices(customer_id,workspace_id,session_id,label,credential_hash,expires_at,chat_access,brief_access)
        VALUES(${who.customer_id},${who.workspace_id},${who.session_id},${label},${hashed},now()+interval '5 minutes',${body.chatConsent === true},${body.briefConsent === true && ["pro", "omni"].includes(w.tier)}) RETURNING id,expires_at`;
      return json("pairing_created", 201, {
        pairingCode: token(who, d.id, value),
        expiresAt: d.expires_at,
      });
    }
    if (path === "/v1/companion/owner/visual" && uuid(body?.id) && body?.consent === true) {
      // Reveal once and clear the stored image in the same transaction. No URL or logs contain it.
      const [receipt] = await tx`WITH candidate AS (
        SELECT id,image_data FROM companion_requests WHERE id=${body.id} AND kind='visual'
          AND image_data IS NOT NULL AND image_expires_at>now() FOR UPDATE
      ) UPDATE companion_requests r SET image_data=NULL,image_expires_at=NULL
        FROM candidate c WHERE r.id=c.id RETURNING c.image_data`;
      return receipt
        ? json("ok", 200, { image: { mediaType: "image/jpeg", data: receipt.image_data } })
        : json("not_found", 404);
    }
    if (path === "/v1/companion/owner/visual/discard" && uuid(body?.id)) {
      const [r] =
        await tx`UPDATE companion_requests SET image_data=NULL,image_expires_at=NULL WHERE id=${body.id} AND image_data IS NOT NULL RETURNING id`;
      return r ? json("discarded") : json("not_found", 404);
    }
    if (path === "/v1/companion/owner/send") {
      const payload = companionPayload(body?.kind, body?.payload);
      if (!payload || !uuid(body?.deviceId) || !uuid(body?.requestId) || body?.consent !== true)
        return json("invalid_request", 400);
      const [d] =
        await tx`SELECT d.id,d.platform FROM companion_devices d JOIN sessions s ON s.id=d.session_id
        WHERE d.id=${body.deviceId} AND d.paired_at IS NOT NULL AND d.revoked_at IS NULL AND d.expires_at>now() AND s.revoked_at IS NULL AND s.expires_at>now()`;
      if (!d) return json("device_unavailable", 404);
      if (body.kind === "visual" && !["mobile-web", "desktop-web"].includes(d.platform))
        return json("unsupported_capability", 403);
      const [quota] =
        await tx`SELECT count(*)::int AS n FROM companion_requests WHERE created_at>now()-interval '1 day'`;
      if (quota.n >= 100) return json("request_limit", 429);
      const [r] =
        await tx`INSERT INTO companion_requests(customer_id,workspace_id,device_id,request_id,kind,payload,expires_at)
        VALUES(${who.customer_id},${who.workspace_id},${d.id},${body.requestId},${body.kind},${payload},now()+interval '10 minutes')
        ON CONFLICT(workspace_id,request_id) DO NOTHING RETURNING id`;
      return r ? json("queued", 201, { id: r.id }) : json("duplicate_request", 409);
    }
    return json("not_found", 404);
  });
}
/** Private inbox receipts are transactional with the decision. Generic copy is intentional:
 * a device label, request payload, image or credential never enters a notification. */
async function notifyDecision(tx: SQL, who: OperationIdentity, id: string, accepted: boolean) {
  await tx`INSERT INTO workspace_notifications(customer_id,workspace_id,scope,source_key,title,body)
    VALUES(${who.customer_id},${who.workspace_id},'personal',${"companion:decision:" + id},
      ${accepted ? "Device request accepted" : "Device request declined"},
      'A paired device recorded a local decision. Review companion history for the receipt.')
    ON CONFLICT(workspace_id,source_key) DO NOTHING`;
}

/** Narrow machine interface. No cookie, no account privileges. The pairing token rotates
 * atomically; each request checks credential, session, entitlement and pause under the lock. */
export async function companionClient(
  db: SQL,
  req: Request,
  path: string,
  infer = intelligence,
  pushConfig = nativePushConfig(),
  appleConfig = apnsConfig(),
) {
  if (
    ![
      "/v1/companion/client/pair",
      "/v1/companion/client/poll",
      "/v1/companion/client/brief",
      "/v1/companion/client/decide",
      "/v1/companion/client/disconnect",
      "/v1/companion/client/push/register",
      "/v1/companion/client/push/unregister",
      "/v1/companion/client/chat/list",
      "/v1/companion/client/chat/detail",
      "/v1/companion/client/chat/send",
    ].includes(path)
  )
    return null;
  if (req.method !== "POST") return json("method_not_allowed", 405);
  const body = await req.json().catch(() => null),
    parsed = parseToken(body?.credential);
  if (!parsed) return json("invalid_credential", 401);
  const { who, id, credential } = parsed,
    hash = await hashActivationToken(credential);
  if (path.includes("/chat/")) {
    // No account cookie, business scope, memory export, deletion or tool authority.
    const authorize = async (tx: SQL) => {
      const [device] =
        await tx`SELECT d.id FROM companion_devices d JOIN sessions s ON s.id=d.session_id
        WHERE d.id=${id} AND d.credential_hash=${hash} AND d.chat_access AND d.paired_at IS NOT NULL
        AND d.platform IN ('android-native','ios-native') AND d.revoked_at IS NULL AND d.expires_at>now()
        AND s.revoked_at IS NULL AND s.expires_at>now() FOR SHARE OF s`;
      return !!device;
    };
    if (!(await scoped(db, who, authorize))) return json("chat_not_authorized", 403);
    const url = new URL("https://internal.invalid/v1/conversations");
    url.searchParams.set("scope", "personal");
    if (body.scope !== undefined && body.scope !== "personal") return json("not_authorized", 403);
    if (path.endsWith("/detail")) {
      if (!uuid(body?.conversationId)) return json("invalid_id", 400);
      url.searchParams.set("id", body.conversationId);
    }
    if (path.endsWith("/send")) {
      return conversations(
        db,
        new Request(url.origin + "/v1/conversations/send", {
          method: "POST",
          body: JSON.stringify({
            scope: "personal",
            conversationId: body.conversationId,
            requestId: body.requestId,
            prompt: body.prompt,
            documentText: body.documentText,
            documentConsent: body.documentConsent,
          }),
        }),
        who,
        "/v1/conversations/send",
        infer,
        authorize,
      );
    }
    return conversations(db, new Request(url), who, "/v1/conversations", infer, authorize);
  }
  return scoped(db, who, async (tx) => {
    // Reject unverified identities before acquiring the workspace lock.
    const [candidate] =
      await tx`SELECT id FROM companion_devices WHERE id=${id} AND credential_hash=${hash} AND revoked_at IS NULL AND expires_at>now()`;
    if (!candidate) return json("invalid_credential", 401);
    const w = await lockWorkspace(tx, who);
    if (!w) return json("not_authorized", 403);
    if (path.endsWith("/disconnect")) {
      // A device may surrender its own credential even while paused or unlicensed.
      const [revoked] = await tx`UPDATE companion_devices SET revoked_at=now()
        WHERE id=${id} AND credential_hash=${hash} AND revoked_at IS NULL
          AND paired_at IS NOT NULL AND expires_at>now() RETURNING id`;
      if (!revoked) return json("invalid_credential", 401);
      await tx`UPDATE companion_requests SET status='cancelled',decided_at=now(),payload='[redacted]'
        WHERE device_id=${id} AND status='pending'`;
      await scrubCompanion(tx);
      return json("revoked");
    }
    if (path.endsWith("/push/unregister")) {
      const [paired] =
        await tx`SELECT id FROM companion_devices WHERE id=${id} AND paired_at IS NOT NULL`;
      if (!paired) return json("invalid_credential", 401);
      await clearNativePush(tx, id);
      return json("unregistered");
    }
    if (!w.tier || w.paused) return json("not_authorized", 403);
    const [d] =
      await tx`SELECT d.id,d.paired_at,d.chat_access,d.brief_access,d.platform,d.push_ciphertext FROM companion_devices d JOIN sessions s ON s.id=d.session_id
      WHERE d.id=${id} AND d.credential_hash=${hash} AND d.revoked_at IS NULL AND d.expires_at>now()
      AND s.revoked_at IS NULL AND s.expires_at>now() FOR SHARE OF s`;
    if (!d) return json("invalid_credential", 401);
    if (path.endsWith("/pair")) {
      if (
        d.paired_at ||
        body?.consent !== true ||
        !["desktop", "mobile-web", "desktop-web", "android-native", "ios-native"].includes(
          body?.platform,
        )
      )
        return json("invalid_pairing", 400);
      const value = secret(),
        hashed = await hashActivationToken(value);
      const [r] =
        await tx`UPDATE companion_devices SET credential_hash=${hashed},platform=${body.platform},paired_at=now(),
        expires_at=now()+interval '24 hours',last_seen_at=now(),
        chat_access=chat_access AND ${body.nativeChatConsent === true && ["android-native", "ios-native"].includes(body.platform)},
        brief_access=brief_access AND ${body.nativeBriefConsent === true && ["android-native", "ios-native"].includes(body.platform) && ["pro", "omni"].includes(w.tier)}
        WHERE id=${id} AND paired_at IS NULL RETURNING expires_at,chat_access,brief_access`;
      return r
        ? json("paired", 200, {
            credential: token(who, id, value),
            expiresAt: r.expires_at,
            chatEnabled: r.chat_access,
            briefEnabled: r.brief_access,
          })
        : json("invalid_pairing", 409);
    }
    if (!d.paired_at) return json("invalid_credential", 401);
    const briefEnabled =
      d.brief_access &&
      ["android-native", "ios-native"].includes(d.platform) &&
      ["pro", "omni"].includes(w.tier);
    if (path.endsWith("/brief")) {
      if (!briefEnabled || (body.scope !== undefined && body.scope !== "personal"))
        return json("not_authorized", 403);
      const brief = await personalBrief(tx);
      return json("ok", 200, {
        generatedAt: brief.generatedAt,
        counts: brief.counts,
        summary: briefNotification(brief),
      });
    }
    if (path.endsWith("/push/register")) {
      if (!["android-native", "ios-native"].includes(d.platform) || body.consent !== true)
        return json("not_authorized", 403);
      const config = d.platform === "ios-native" ? appleConfig : pushConfig;
      if (!config) return json("push_not_configured", 503);
      return (await registerNativePush(tx, who, id, body.token, config))
        ? json("registered", 201)
        : json("invalid_push_token", 400);
    }
    await scrubCompanion(tx);
    if (path.endsWith("/poll")) {
      await tx`UPDATE companion_devices SET last_seen_at=now() WHERE id=${id}`;
      const requests =
        await tx`SELECT id,kind,payload,expires_at FROM companion_requests WHERE device_id=${id} AND status='pending' AND expires_at>now() ORDER BY created_at LIMIT 10`;
      return json("ok", 200, {
        requests,
        chatEnabled: d.chat_access,
        briefEnabled,
        pushAvailable:
          d.platform === "ios-native"
            ? !!appleConfig
            : !!pushConfig && d.platform === "android-native",
        pushRegistered: !!d.push_ciphertext,
      });
    }
    if (!uuid(body?.id) || typeof body?.accept !== "boolean") return json("invalid_decision", 400);
    const [pending] =
      await tx`SELECT id,kind,payload FROM companion_requests WHERE id=${body.id} AND device_id=${id} AND status='pending' AND expires_at>now() FOR UPDATE`;
    if (!pending) return json("request_unavailable", 409);
    const image = body?.image;
    if (pending.kind === "visual" && body.accept) {
      if (body.visualConsent !== true || !validImage(image) || image.mediaType !== "image/jpeg")
        return json("invalid_image", 400);
      await tx`UPDATE companion_requests SET status='accepted',decided_at=now(),payload='[redacted]',image_data=${image.data},image_expires_at=now()+interval '10 minutes' WHERE id=${pending.id}`;
      await notifyDecision(tx, who, pending.id, true);
      return json("accepted", 200);
    }
    if (image !== undefined) return json("invalid_image", 400);
    await tx`UPDATE companion_requests SET status=${body.accept ? "accepted" : "declined"},decided_at=now(),payload='[redacted]' WHERE id=${pending.id}`;
    await notifyDecision(tx, who, pending.id, body.accept);
    return json(
      body.accept ? "accepted" : "declined",
      200,
      body.accept ? { request: pending } : {},
    );
  });
}
