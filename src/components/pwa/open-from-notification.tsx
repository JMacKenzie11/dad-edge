"use client";

import { useEffect } from "react";

/**
 * Moves the page to wherever a tapped notification points. The service
 * worker (public/sw.js) can't navigate a window in Safari, so it posts
 * {type: "app-open", url} and this component, mounted on every page by the
 * root layout, does the move. On a cold start it also tells the worker the
 * page is ready, so a tap that had to launch the app still lands on the
 * right page.
 *
 * It never registers a worker; registration happens in the signed-in shell
 * (src/components/pwa/pwa-bridge.tsx).
 */
export function OpenFromNotification() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (!d || d.type !== "app-open" || typeof d.url !== "string") return;
      const u = new URL(d.url, location.origin);
      if (u.origin !== location.origin) return; // never leave the app
      if (u.pathname + u.search === location.pathname + location.search) return;
      location.assign(u.href);
    };
    sw.addEventListener("message", onMessage);
    sw.startMessages();
    if (sw.controller) sw.controller.postMessage({ type: "app-ready" });
    return () => sw.removeEventListener("message", onMessage);
  }, []);
  return null;
}
