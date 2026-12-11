"use server";

import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { isPushServiceEndpoint } from "@/lib/push/endpoint";
import { sendPush } from "@/lib/push/send";

/**
 * What the notifications card on /me/profile calls. Saving and removing go
 * through the member's own database client, so the access rules make sure
 * he only ever touches his own devices (migration
 * 20261211000001_push_subscriptions.sql). DECISIONS.md "Installable app and
 * push notifications".
 */

export type PushResult = { ok: true } | { ok: false; error: string };
export type PushDevice = { label: string; since: string };

const TEST_GAP_MS = 20_000;

async function signedIn() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/** The public half of the VAPID key pair; null when push isn't set up. */
export async function pushPublicKey(): Promise<string | null> {
  return process.env.VAPID_PUBLIC_KEY || null;
}

const SaveSchema = z.object({
  endpoint: z.string().max(1000),
  p256dh: z.string().min(20).max(200),
  auth: z.string().min(8).max(100),
  deviceLabel: z.string().max(120).optional(),
});

export async function saveSubscription(input: z.input<typeof SaveSchema>): Promise<PushResult> {
  const { supabase, user } = await signedIn();
  if (!user) return { ok: false, error: "Sign in again, then turn notifications on." };
  const parsed = SaveSchema.safeParse(input);
  if (!parsed.success || !isPushServiceEndpoint(parsed.data.endpoint)) {
    return { ok: false, error: "This browser gave an address we can't send notifications to." };
  }
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.p256dh,
    p_auth: parsed.data.auth,
    p_device_label: parsed.data.deviceLabel ?? null,
  });
  if (error) {
    console.warn("[push] save failed: %s", error.message);
    return { ok: false, error: "Couldn't turn notifications on. Try again in a minute." };
  }
  return { ok: true };
}

export async function removeSubscription(endpoint: string): Promise<PushResult> {
  const { supabase, user } = await signedIn();
  if (!user || typeof endpoint !== "string") return { ok: true }; // nothing of his to remove
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) {
    console.warn("[push] remove failed: %s", error.message);
    return { ok: false, error: "Couldn't turn notifications off. Try again in a minute." };
  }
  return { ok: true };
}

/**
 * Whether this device is on for this member, and his devices that are. A
 * browser can hold a subscription the server has since dropped, so "on"
 * needs both.
 */
export async function subscriptionState(
  endpoint: string | null,
): Promise<{ on: boolean; checked: boolean; devices: PushDevice[] }> {
  const { supabase, user } = await signedIn();
  if (!user) return { on: false, checked: false, devices: [] };
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("endpoint, device_label, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });
  // checked: false when the answer is unknown, so callers never unsubscribe
  // a device over a failed read.
  if (error) return { on: false, checked: false, devices: [] };
  const rows = (data ?? []) as { endpoint: string; device_label: string | null; created_at: string }[];
  return {
    on: endpoint !== null && rows.some((r) => r.endpoint === endpoint),
    checked: true,
    devices: rows.map((r) => ({ label: r.device_label ?? "Device", since: r.created_at })),
  };
}

/** Sends a test to the caller's own devices, at most one every 20 seconds. */
export async function sendTest(): Promise<PushResult> {
  const { user } = await signedIn();
  if (!user) return { ok: false, error: "Sign in again, then send the test." };
  const svc = createSupabaseServiceClient();
  const { data: last } = await svc
    .from("push_log")
    .select("created_at")
    .eq("user_id", user.id)
    .eq("kind", "test")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last && Date.now() - new Date((last as { created_at: string }).created_at).getTime() < TEST_GAP_MS) {
    return { ok: false, error: "A test just went out. Give it 20 seconds before sending another." };
  }
  // Mark the attempt before sending, so a second press during a slow send
  // sees it and waits.
  await svc.from("push_log").insert({ user_id: user.id, kind: "test", outcome: "requested" });
  try {
    const tally = await sendPush(user.id, "test", {
      title: "Notifications are on",
      body: "This is your test. Tap it to open your profile.",
      url: "/me/profile",
      tag: "test",
    });
    if (tally.sent > 0) return { ok: true };
    if (tally.sent + tally.gone + tally.failed + tally.refused === 0) {
      return { ok: false, error: "No device has notifications on. Turn them on first." };
    }
    return { ok: false, error: "The test didn't reach your device. Turn notifications off and on again, then retry." };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[push] test send failed: %s", message);
    if (message.includes("VAPID")) return { ok: false, error: "Notifications aren't set up on the server yet." };
    return { ok: false, error: "Couldn't send the test. Try again in a minute." };
  }
}
