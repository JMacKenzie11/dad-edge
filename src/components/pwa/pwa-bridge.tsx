"use client";

import { useEffect } from "react";
import { listenForInstallPrompt } from "@/lib/pwa/install-prompt";
import { dropForeignSubscription } from "@/lib/push/client";

/**
 * Mounted once in the signed-in shell. Catches the browser's one early
 * install offer, registers the notifications-only service worker after the
 * page has loaded (so it never competes with the page for the network),
 * clears the number on the app icon whenever the app opens, and drops a
 * subscription this browser still holds for someone no longer signed in.
 *
 * A failed registration says nothing: the app works the same without it.
 */
export function PwaBridge() {
  useEffect(() => {
    listenForInstallPrompt();
    (navigator as Navigator & { clearAppBadge?: () => Promise<void> }).clearAppBadge?.().catch(() => {});
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then(() => dropForeignSubscription())
        .catch(() => {});
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}
