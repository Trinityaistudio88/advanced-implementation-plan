import { callApi } from "@/integrations/api";
import type { PluginManifest } from "@/domain/workflow/plugin";
export const marketplaceService = {
  list: () => callApi("plugins"),
  catalog: () => callApi("plugins/catalog"),
  inspect: (manifest: PluginManifest) => callApi("plugins/inspect", { manifest }),
  reviewVersion: (id: string, version: string) =>
    callApi("plugins/" + id + "/review-version", { version }),
  install: (manifest: PluginManifest, reviewDigest: string) =>
    callApi("plugins", { manifest, permissions: manifest.permissions, reviewDigest }),
  disable: (id: string) => callApi("plugins/" + id + "/disable", {}),
};
