/* Push notifications only. There is deliberately no fetch handler and no cache: the app is
 * always loaded from the server, so a preview or an update can never go stale. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  // Browsers require a visible notification for every push.
  event.waitUntil(
    self.registration.showNotification(String(data.title || "TRINITY"), {
      body: data.body ? String(data.body) : undefined,
      icon: "/icon-192.png",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Always the app's own page; nothing in a message can choose the destination.
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((open) => (open[0] ? open[0].focus() : self.clients.openWindow("/notifications"))),
  );
});
