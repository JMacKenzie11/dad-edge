/**
 * A push subscription's endpoint is a URL the browser hands us, and the
 * server then makes a request to it. Taken on trust, any signed-in member
 * could save any URL and have the server call it for him. So only the
 * browsers' own push services are accepted, when saving and again before
 * every send (src/lib/push/send.ts).
 */
const EXACT = new Set([
  "fcm.googleapis.com", // Chrome, Edge on Android, Samsung Internet
  "android.googleapis.com",
  "updates.push.services.mozilla.com", // Firefox
  "web.push.apple.com", // Safari, iPhone and iPad Home Screen apps
]);
const SUFFIXES = [".push.apple.com", ".notify.windows.com"]; // Apple; Edge on Windows (WNS)

export function isPushServiceEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.port || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return EXACT.has(host) || SUFFIXES.some((s) => host.endsWith(s) && host.length > s.length);
}
