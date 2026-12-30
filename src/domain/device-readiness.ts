/** Local capability presence is not permission, working hardware or device certification. */
export const DEVICE_CHECKS = [
  "secureContext",
  "installedMode",
  "serviceWorker",
  "push",
  "microphoneCamera",
  "screenCapture",
  "speechRecognition",
  "speechSynthesis",
  "share",
] as const;
export type DeviceCheck = (typeof DEVICE_CHECKS)[number];
export type DeviceCapabilities = Record<DeviceCheck, boolean>;
export function deviceReadiness(capabilities: DeviceCapabilities, at = new Date()) {
  return {
    format: "trinity.device-readiness/1",
    observedAt: at.toISOString(),
    evidence: "browser_api_presence_only",
    physicalDeviceCertified: false,
    nativeControlAuthorized: false,
    checks: DEVICE_CHECKS.map((key) => ({ key, detected: capabilities[key] === true })),
  } as const;
}
