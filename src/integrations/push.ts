import { callApi } from "./api";

export const pushSupported = () =>
  typeof navigator !== "undefined" &&
  "serviceWorker" in navigator &&
  typeof window !== "undefined" &&
  "PushManager" in window &&
  "Notification" in window;

const current = async () => {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/sw.js");
  return (await registration?.pushManager.getSubscription()) ?? null;
};

export const pushEnabled = async () => (await current()) !== null;

const keyBytes = (value: string) =>
  Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Must run from a click: browsers only show the permission prompt then. */
export async function enablePush(publicKey: string) {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("permission_denied");
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  // A subscription made for an earlier server identity cannot be reused.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  try {
    await callApi("automation/push/subscribe", subscription.toJSON());
  } catch (error) {
    await subscription.unsubscribe();
    throw error;
  }
}

/** Re-binds an already subscribed device to the current sign-in. The server delivers only to
 * devices with a live session, so without this a device goes quiet after signing in again. */
export async function renewPush() {
  try {
    const subscription = await current();
    if (subscription)
      await callApi("automation/push/subscribe", { ...subscription.toJSON(), renew: true });
  } catch {
    // Best effort: the next visit tries again.
  }
}

/** Also used before signing out, so a shared device stops receiving this account's notices.
 * The browser side is removed even when the server cannot be told. */
export async function disablePush() {
  try {
    const subscription = await current();
    if (!subscription) return;
    await callApi("automation/push/unsubscribe", { endpoint: subscription.endpoint }).catch(
      () => {},
    );
    await subscription.unsubscribe();
  } catch {
    // Signing out must not fail because of notifications.
  }
}
