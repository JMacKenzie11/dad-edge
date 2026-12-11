"use client";

import {
  removeSubscription,
  saveSubscription,
  subscriptionState,
  type PushResult,
} from "@/app/(app)/me/profile/push-actions";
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
  const key = base64UrlToBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with a different key (dev vs production on the same
  // origin, or keys that changed) can never receive our sends: start over.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { keys } = sub.toJSON();
  return saveSubscription({
    endpoint: sub.endpoint,
    p256dh: keys?.p256dh ?? "",
    auth: keys?.auth ?? "",
    deviceLabel: deviceLabel(detectDevice(navigator.userAgent, navigator.maxTouchPoints)),
  });
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

/**
 * Unsubscribes the browser first, then removes the device on the server.
 * Browser first: once it's unsubscribed nothing can show on this device,
 * whatever the server does. A row the server keeps by mistake points at a
 * dead address, and the next send deletes it (404/410).
 */
export async function turnOff(): Promise<PushResult> {
  const sub = await currentSubscription();
  if (!sub) return { ok: true };
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => false);
  return removeSubscription(endpoint);
}

/**
 * Before sign-out: forget this device, so a shared computer never shows one
 * member's notifications to whoever signs in next. The browser unsubscribes
 * before the server is asked anything, and sign-out never waits more than
 * `limitMs` for the server.
 */
export async function forgetThisDevice(limitMs = 2000): Promise<void> {
  const work = turnOff().catch(() => undefined);
  await Promise.race([work, new Promise((r) => setTimeout(r, limitMs))]);
}

/**
 * On every load of the signed-in shell: a session can end without the
 * sign-out button (it expired, he signed out on another device), leaving
 * this browser subscribed for the last person. If the server doesn't have
 * this device for whoever is signed in now, unsubscribe it. A failed check
 * leaves things as they are.
 */
export async function dropForeignSubscription(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  const state = await subscriptionState(sub.endpoint).catch(() => null);
  if (state && state.checked && !state.on) await sub.unsubscribe().catch(() => false);
}
