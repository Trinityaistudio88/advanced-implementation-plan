import type { ImageInput } from "@/domain/media";
import { callApi } from "@/integrations/api";
export type CompanionDevice = {
  id: string;
  label: string;
  platform: string | null;
  paired_at: string | null;
  last_seen_at: string | null;
  active: boolean;
  chat_access?: boolean;
  brief_access?: boolean;
  revoked_at: string | null;
  expires_at: string;
};
export type CompanionRequest = {
  id: string;
  device_id: string;
  kind: string;
  status: string;
  created_at: string;
  decided_at: string | null;
  image_available: boolean;
};
export type IncomingRequest = {
  id: string;
  kind: "note" | "link" | "visual";
  payload: string;
  expires_at: string;
};
export const companionService = {
  list: (): Promise<{ devices: CompanionDevice[]; requests: CompanionRequest[] }> =>
    callApi("companion/owner"),
  pair: (
    label: string,
    chatConsent = false,
    briefConsent = false,
  ): Promise<{ pairingCode: string; expiresAt: string }> =>
    callApi("companion/owner/pair", { label, consent: true, chatConsent, briefConsent }),
  revoke: (id: string) => callApi("companion/owner/revoke", { id }),
  cancel: (id: string) => callApi("companion/owner/cancel", { id }),
  emergencyStop: (): Promise<{ revoked: number; cancelled: number }> =>
    callApi("companion/owner/emergency-stop", { confirm: true }),
  disconnect: (credential: string) => callApi("companion/client/disconnect", { credential }),
  send: (deviceId: string, kind: "note" | "link" | "visual", payload: string) =>
    callApi("companion/owner/send", {
      deviceId,
      kind,
      payload,
      requestId: crypto.randomUUID(),
      consent: true,
    }),
  visual: (id: string): Promise<{ image: ImageInput }> =>
    callApi("companion/owner/visual", { id, consent: true }),
  discard: (id: string) => callApi("companion/owner/visual/discard", { id }),
  share: (credential: string, id: string, image: ImageInput) =>
    callApi("companion/client/decide", {
      credential,
      id,
      accept: true,
      visualConsent: true,
      image,
    }),
  connect: (
    credential: string,
    platform: "mobile-web" | "desktop-web",
  ): Promise<{ credential: string; expiresAt: string }> =>
    callApi("companion/client/pair", { credential, platform, consent: true }),
  poll: (credential: string): Promise<{ requests: IncomingRequest[] }> =>
    callApi("companion/client/poll", { credential }),
  decide: (
    credential: string,
    id: string,
    accept: boolean,
  ): Promise<{ request?: IncomingRequest }> =>
    callApi("companion/client/decide", { credential, id, accept }),
};
