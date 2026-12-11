import { sendNotification, WebPushError } from "web-push";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { isPushServiceEndpoint } from "./endpoint";

/**
 * Sends a push notification to every device a member has turned them on
 * for. Server only (service role). Every attempt is logged to push_log by
 * outcome; the message text never is.
 *
 * Per device:
 *   accepted          → last_success_at = now, failure_count = 0
 *   404 or 410        → the device unsubscribed: delete the row
 *   timeout or 5xx    → try once more, then failure_count + 1
 *   any other failure → failure_count + 1
 *   5 failures in a row → delete the row (a device that never takes a send,
 *                       e.g. saved under a key we no longer use). Not on
 *                       401/403 alone: a bad server key gives those too, and
 *                       that must not wipe every member's devices.
 *   not a push service→ no request at all, delete the row
 *
 * DECISIONS.md "Installable app and push notifications".
 */

export type PushKind =
  | "test"
  | "plan_week"
  | "plan_this_week"
  | "open_missions"
  | "plan_week_open_missions"
  | "plan_this_week_open_missions"
  /** An admin's sample of any reminder, sent to his own devices. */
  | "sample";

export type PushMessage = {
  title: string;
  body: string;
  /** A path inside the app, e.g. "/me/profile". The worker refuses anything else. */
  url: string;
  /** Same tag replaces the last notification of that kind on the device. */
  tag?: string;
  /** Number on the app icon, where supported. */
  badge?: number;
};

export type Device = { id: string; endpoint: string; p256dh: string; auth: string };

export type Outcome = "sent" | "gone" | "failed" | "refused";

/** One request to a push service. Resolves with its status code; throws on failure. */
export type Transport = (device: Device, payload: string) => Promise<number>;

const TTL_SECONDS = 12 * 60 * 60;
/** Consecutive failed sends after which a device is deleted. */
export const MAX_FAILURES = 5;
const TIMEOUT_MS = 10_000;

function vapid() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) {
    throw new Error(
      "Push notifications need VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT set (see .env.local.example).",
    );
  }
  return { publicKey, privateKey, subject };
}

export const webPushTransport: Transport = async (device, payload) => {
  const res = await sendNotification(
    { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
    payload,
    { TTL: TTL_SECONDS, urgency: "normal", timeout: TIMEOUT_MS, vapidDetails: vapid() },
  );
  return res.statusCode;
};

function statusOf(err: unknown): number | null {
  if (err instanceof WebPushError) return err.statusCode;
  const code = (err as { statusCode?: unknown } | null)?.statusCode;
  return typeof code === "number" ? code : null;
}

/** Worth one more try: a timeout or network error (no status), or a 5xx. */
function retryable(status: number | null): boolean {
  return status === null || status >= 500;
}

/**
 * Decides one device's outcome. Pure apart from the transport, so the rules
 * above are tested without a network or a database (send.test.ts).
 */
export async function deliverOne(
  device: Device,
  payload: string,
  transport: Transport,
): Promise<{ outcome: Outcome; status: number | null }> {
  if (!isPushServiceEndpoint(device.endpoint)) return { outcome: "refused", status: null };
  let status: number | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      status = await transport(device, payload);
      return { outcome: "sent", status };
    } catch (err) {
      status = statusOf(err);
      if (status === 404 || status === 410) return { outcome: "gone", status };
      if (!retryable(status)) break;
    }
  }
  return { outcome: "failed", status };
}

/** What to do with a device's row after a send. */
export function rowAction(outcome: Outcome, failureCount: number): "touch" | "delete" | "count" {
  if (outcome === "sent") return "touch";
  if (outcome === "gone" || outcome === "refused") return "delete";
  return failureCount + 1 >= MAX_FAILURES ? "delete" : "count";
}

export async function sendPush(
  userId: string,
  kind: PushKind,
  message: PushMessage,
  transport: Transport = webPushTransport,
  options?: {
    /**
     * Leave the device rows alone: no failure count, no deletion, no
     * last_success_at. For a check (the admin's samples), which must never
     * remove the very device it's checking because the server is misbehaving.
     */
    keepDevices?: boolean;
  },
): Promise<Record<Outcome, number>> {
  if (transport === webPushTransport) vapid(); // missing keys: a clear error, not a silent no-op
  const svc = createSupabaseServiceClient();
  const { data, error } = await svc
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth, failure_count")
    .eq("user_id", userId);
  if (error) throw new Error(`push: couldn't read devices: ${error.message}`);

  const payload = JSON.stringify(message);
  const tally: Record<Outcome, number> = { sent: 0, gone: 0, failed: 0, refused: 0 };
  for (const row of (data ?? []) as (Device & { failure_count: number })[]) {
    const { outcome, status } = await deliverOne(row, payload, transport);
    tally[outcome] += 1;
    const action = options?.keepDevices ? null : rowAction(outcome, row.failure_count);
    if (action === null) {
      // keepDevices: report only.
    } else if (action === "touch") {
      await svc
        .from("push_subscriptions")
        .update({ last_success_at: new Date().toISOString(), failure_count: 0 })
        .eq("id", row.id);
    } else if (action === "delete") {
      await svc.from("push_subscriptions").delete().eq("id", row.id);
    } else {
      await svc
        .from("push_subscriptions")
        .update({ failure_count: row.failure_count + 1 })
        .eq("id", row.id);
    }
    await svc.from("push_log").insert({ user_id: userId, kind, outcome, status_code: status });
  }
  return tally;
}

/** Every member with at least one device turned on, for the reminder job. */
export async function usersWithPushDevices(): Promise<string[]> {
  const svc = createSupabaseServiceClient();
  const ids = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await svc
      .from("push_subscriptions")
      .select("id, user_id")
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(`push: couldn't list devices: ${error.message}`);
    for (const r of (data ?? []) as { user_id: string }[]) ids.add(r.user_id);
    if ((data ?? []).length < 1000) break;
  }
  return [...ids];
}
