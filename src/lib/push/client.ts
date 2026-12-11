"use client";

import { removeSubscription, saveSubscription, type PushResult } from "@/app/(app)/me/profile/push-actions";
import { detectDevice, deviceLabel } from "@/lib/pwa/device";

/** Browser side of push notifications. Every call here is browser-only. */

export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** This device's subscription, without registering a worker or asking anything. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/**
 * Turns notifications on for this device. Call it only from a button press:
 * browsers refuse permission prompts that a click didn't start.
 */
export async function turnOn(publicKey: string): Promise<PushResult & { blocked?: boolean }> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { ok: false, blocked: permission === "denied", error: "Notifications weren't allowed on this device." };
  }
  // The shell registers the worker after load; register here too in case
  // the button is pressed first. Registering twice is harmless.
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) }));
  const { keys } = sub.toJSON();
  return saveSubscription({
    endpoint: sub.endpoint,
    p256dh: keys?.p256dh ?? "",
    auth: keys?.auth ?? "",
    deviceLabel: deviceLabel(detectDevice(navigator.userAgent, navigator.maxTouchPoints)),
  });
}

/** Removes the device on the server first, then unsubscribes the browser. */
export async function turnOff(): Promise<PushResult> {
  const sub = await currentSubscription();
  if (!sub) return { ok: true };
  const res = await removeSubscription(sub.endpoint);
  if (!res.ok) return res;
  await sub.unsubscribe().catch(() => false);
  return { ok: true };
}

/**
 * Before sign-out: forget this device, so a shared computer never shows one
 * member's notifications to whoever signs in next. Never holds sign-out up
 * for more than `limitMs`.
 */
export async function forgetThisDevice(limitMs = 2000): Promise<void> {
  const work = turnOff().catch(() => undefined);
  await Promise.race([work, new Promise((r) => setTimeout(r, limitMs))]);
}
