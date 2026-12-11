/*
 * Dad Edge OS service worker: notifications only.
 *
 * It shows push notifications and opens the right page when one is tapped.
 * It has NO fetch handler and keeps NO cache, on purpose:
 *   - In Safari the worker runs in the page's own process; a worker that
 *     answers page loads can take pages down with it. With no fetch handler
 *     every request goes straight to the network.
 *   - Every page is a member's private data behind his sign-in. Nothing is
 *     kept on the device.
 * src/lib/push/service-worker.test.ts fails if a fetch handler or a cache
 * call appears here. DECISIONS.md "Installable app and push notifications".
 */

self.addEventListener("install", () => self.skipWaiting());

// Delete any cache an earlier version left behind, then take over open pages.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Only a path inside this app: "/x", never "//host" or a full URL.
function appPath(url) {
  return typeof url === "string" && url[0] === "/" && url[1] !== "/" && url[1] !== "\\" ? url : null;
}

const ICON = "/icons/app-192.png";
const BADGE = "/icons/app-badge-96.png";
const HOME = "/today"; // where a notification with no page opens

self.addEventListener("push", (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = {};
  }
  const url = appPath(msg.url) || HOME;
  const shown = self.registration.showNotification(
    typeof msg.title === "string" && msg.title ? msg.title : "Dad Edge OS",
    {
      body: typeof msg.body === "string" ? msg.body : "",
      icon: ICON,
      badge: BADGE,
      tag: typeof msg.tag === "string" ? msg.tag : "dad-edge", // same tag replaces the last one
      renotify: true,
      data: { url },
    },
  );
  // A number on the app icon, where the device supports it.
  const badge =
    typeof msg.badge === "number" && "setAppBadge" in self.navigator
      ? (msg.badge > 0 ? self.navigator.setAppBadge(msg.badge) : self.navigator.clearAppBadge()).catch(() => {})
      : Promise.resolve();
  event.waitUntil(Promise.all([shown, badge]));
});

// Opening the right page on a tap. Safari has no WindowClient.navigate(),
// so the worker tells the open window where to go and the page moves
// itself (src/components/pwa/open-from-notification.tsx).
let pendingOpen = null;

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = appPath(event.notification.data && event.notification.data.url) || HOME;
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (!open) {
        // Only a cold start needs the address kept for its first page.
        pendingOpen = { url: target, at: Date.now() };
        return self.clients.openWindow(target);
      }
      open.postMessage({ type: "app-open", url: target });
      return open.focus().catch(() => {});
    }),
  );
});

// An app the tap had to start may open at its start page instead. The first
// page to load asks for the address, for up to a minute.
self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "app-ready" || !event.source) return;
  const pending = pendingOpen;
  pendingOpen = null;
  if (pending && Date.now() - pending.at < 60000) {
    event.source.postMessage({ type: "app-open", url: pending.url });
  }
});
