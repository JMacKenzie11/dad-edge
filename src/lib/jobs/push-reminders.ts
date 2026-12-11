import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { sendPush, usersWithPushDevices, webPushTransport, type Transport } from "@/lib/push/send";
import { morningReminder, reminderClock, REMINDER_HOUR } from "@/lib/push/reminders";
import type { JobResult } from "@/lib/jobs/utils";

/**
 * The 8 AM reminder push, run every hour (vercel.json). For each member with
 * a device turned on, once it's 8 AM in his community's time zone:
 *
 *   - Sunday: plan next week, unless he already has a mission of his own set
 *     for it (challenge missions fill themselves in, so they don't count).
 *   - Any day: his missions whose last day was yesterday and are still open,
 *     as one grouped notification, while that week can still be changed.
 *
 * Both on a Sunday go out as one notification; never more than one a morning.
 * A row in push_reminders_sent, written before sending, stops a second run
 * the same day from sending it again. `force` skips the 8 AM check (manual
 * runs); the once-a-day rule still holds.
 *
 * DECISIONS.md "Morning reminder pushes".
 */

type Membership = {
  user_id: string;
  joined_at: string;
  communities:
    | { timezone: string; week_lock_days: number; status: string }
    | { timezone: string; week_lock_days: number; status: string }[]
    | null;
};

export async function runPushReminders(
  now: Date = new Date(),
  options?: { force?: boolean; transport?: Transport },
): Promise<JobResult> {
  const job = "push-reminders";
  const svc = createSupabaseServiceClient();
  const errors: string[] = [];
  let processed = 0;
  let sent = 0;

  let userIds: string[];
  try {
    userIds = await usersWithPushDevices();
  } catch (e) {
    return { job, ok: false, errors: [(e as Error).message] };
  }
  if (userIds.length === 0) return { job, ok: true, processed: 0, sent: 0, errors };

  // Active memberships in active communities. His time zone is the one of
  // the community he joined first; his edit grace is the largest of them,
  // as on /missions (getEditWindow).
  const memberships: Membership[] = [];
  for (let i = 0; i < userIds.length; i += 200) {
    const { data, error } = await svc
      .from("memberships")
      .select("user_id, joined_at, communities:community_id(timezone, week_lock_days, status)")
      .in("user_id", userIds.slice(i, i + 200))
      .eq("status", "active");
    if (error) return { job, ok: false, errors: [`memberships: ${error.message}`] };
    memberships.push(...((data ?? []) as Membership[]));
  }

  const byUser = new Map<string, { joined_at: string; timezone: string; grace: number }[]>();
  for (const m of memberships) {
    const c = Array.isArray(m.communities) ? m.communities[0] : m.communities;
    if (!c || c.status !== "active") continue;
    const list = byUser.get(m.user_id) ?? [];
    list.push({ joined_at: m.joined_at, timezone: c.timezone, grace: c.week_lock_days });
    byUser.set(m.user_id, list);
  }

  for (const [userId, communities] of byUser) {
    communities.sort((a, b) => a.joined_at.localeCompare(b.joined_at));
    const timezone = communities[0].timezone;
    const grace = Math.max(...communities.map((c) => c.grace));
    const clock = reminderClock(now, timezone, grace);
    if (!options?.force && clock.hour !== REMINDER_HOUR) continue;
    processed += 1;

    try {
      let nextWeekPlanned = true;
      if (clock.isSunday) {
        const { count, error } = await svc
          .from("missions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .is("challenge_id", null)
          .neq("status", "abandoned")
          .gte("target_date", clock.nextMonday)
          .lte("target_date", clock.nextSunday);
        if (error) throw new Error(`next week: ${error.message}`);
        nextWeekPlanned = (count ?? 0) > 0;
      }

      let openYesterday: { description: string }[] = [];
      if (clock.yesterdayEditable) {
        const { data, error } = await svc
          .from("missions")
          .select("description")
          .eq("user_id", userId)
          .eq("target_date", clock.yesterday)
          .in("status", ["planned", "missed"])
          .order("created_at");
        if (error) throw new Error(`open missions: ${error.message}`);
        openYesterday = (data ?? []) as { description: string }[];
      }

      const reminder = morningReminder({ ...clock, nextWeekPlanned, openYesterday });
      if (!reminder) continue;

      // Claim the day before sending: a second run finds the row and stops.
      const { error: claimError } = await svc
        .from("push_reminders_sent")
        .insert({ user_id: userId, sent_on: clock.today, slot: "morning" });
      if (claimError) {
        if (claimError.code === "23505") continue;
        throw new Error(`claim: ${claimError.message}`);
      }

      const tally = await sendPush(userId, reminder.kind, reminder.message, options?.transport ?? webPushTransport);
      if (tally.sent > 0) sent += 1;
    } catch (e) {
      errors.push(`${userId}: ${(e as Error).message}`);
    }
  }

  return { job, ok: errors.length === 0, processed, sent, errors };
}
