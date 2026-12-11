import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { sendPush, usersWithPushDevices, webPushTransport, type Transport } from "@/lib/push/send";
import {
  morningReminder,
  reminderClock,
  REMINDER_HOUR,
  REMINDER_LAST_HOUR,
  type ReminderClock,
} from "@/lib/push/reminders";
import type { JobResult } from "@/lib/jobs/utils";

/**
 * The morning reminder push, run every hour (vercel.json). For each member
 * with a device turned on, from 8 AM in his community's time zone:
 *
 *   - Sunday: plan next week, unless he already has a mission of his own set
 *     for it (challenge missions fill themselves in, so they don't count).
 *   - Monday: plan this week, on the same rule, for a man who let Sunday's
 *     reminder go by.
 *   - Any day: his missions whose last day was yesterday and are still open,
 *     as one grouped notification, while that week can still be changed.
 *
 * Planning and open missions together go out as one notification; never more
 * than one a morning.
 * A row in push_reminders_sent, written before sending, marks the morning
 * done. A member who hasn't had it is picked up by any run from 8 AM to
 * 11:59 AM his time, so a run that timed out or a missed cron is caught up by
 * the next one, and a manual run from the job runner does the same. `force`
 * skips the hours (tests and dev checks only); the once-a-day rule still holds.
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

/** Members handled at once. Each is a few queries and a push per device. */
const CONCURRENCY = 5;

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

  // His time zone: the community he joined first, as on /missions
  // (getEditWindow). His edit grace: the largest across his active
  // memberships, as the week-lock trigger counts it. Someone with no active
  // community gets nothing.
  const byUser = new Map<string, { joined_at: string; timezone: string; grace: number; active: boolean }[]>();
  for (const m of memberships) {
    const c = Array.isArray(m.communities) ? m.communities[0] : m.communities;
    if (!c) continue;
    const list = byUser.get(m.user_id) ?? [];
    list.push({ joined_at: m.joined_at, timezone: c.timezone, grace: c.week_lock_days, active: c.status === "active" });
    byUser.set(m.user_id, list);
  }

  const due: { userId: string; clock: ReminderClock }[] = [];
  for (const [userId, communities] of byUser) {
    if (!communities.some((c) => c.active)) continue;
    communities.sort((a, b) => a.joined_at.localeCompare(b.joined_at));
    try {
      const clock = reminderClock(now, communities[0].timezone, Math.max(...communities.map((c) => c.grace)));
      if (!options?.force && (clock.hour < REMINDER_HOUR || clock.hour > REMINDER_LAST_HOUR)) continue;
      due.push({ userId, clock });
    } catch (e) {
      // A time zone the date library can't read: skip him, not everyone.
      errors.push(`${userId}: time zone "${communities[0].timezone}": ${(e as Error).message}`);
    }
  }
  if (due.length === 0) return { job, ok: errors.length === 0, processed, sent, errors };

  // Who already had this morning's reminder.
  const done = new Set<string>();
  for (let i = 0; i < due.length; i += 200) {
    const slice = due.slice(i, i + 200);
    const { data, error } = await svc
      .from("push_reminders_sent")
      .select("user_id, sent_on")
      .in("user_id", slice.map((d) => d.userId))
      .in("sent_on", [...new Set(slice.map((d) => d.clock.today))])
      .eq("slot", "morning");
    if (error) return { job, ok: false, errors: [...errors, `already sent: ${error.message}`] };
    for (const r of (data ?? []) as { user_id: string; sent_on: string }[]) done.add(`${r.user_id}|${r.sent_on}`);
  }
  const todo = due.filter((d) => !done.has(`${d.userId}|${d.clock.today}`));

  async function remind({ userId, clock }: { userId: string; clock: ReminderClock }) {
    processed += 1;
    try {
      // A week counts as planned once it holds one mission of his own.
      // Challenge missions fill themselves in, so they don't count.
      const hasOwnMission = async (from: string, to: string): Promise<boolean> => {
        const { count, error } = await svc
          .from("missions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .is("challenge_id", null)
          .neq("status", "abandoned")
          .gte("target_date", from)
          .lte("target_date", to);
        if (error) throw new Error(`missions ${from}: ${error.message}`);
        return (count ?? 0) > 0;
      };
      const nextWeekPlanned = clock.isSunday ? await hasOwnMission(clock.nextMonday, clock.nextSunday) : true;
      const thisWeekPlanned = clock.isMonday ? await hasOwnMission(clock.thisMonday, clock.thisSunday) : true;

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

      const reminder = morningReminder({ ...clock, nextWeekPlanned, thisWeekPlanned, openYesterday });
      if (!reminder) return;

      // Claim the morning before sending: a run that overlaps this one finds
      // the row and stops.
      const { error: claimError } = await svc
        .from("push_reminders_sent")
        .insert({ user_id: userId, sent_on: clock.today, slot: "morning" });
      if (claimError) {
        if (claimError.code === "23505") return;
        throw new Error(`claim: ${claimError.message}`);
      }

      const tally = await sendPush(userId, reminder.kind, reminder.message, options?.transport ?? webPushTransport);
      if (tally.sent > 0) sent += 1;
    } catch (e) {
      errors.push(`${userId}: ${(e as Error).message}`);
    }
  }

  for (let i = 0; i < todo.length; i += CONCURRENCY) {
    await Promise.all(todo.slice(i, i + CONCURRENCY).map(remind));
  }

  return { job, ok: errors.length === 0, processed, sent, errors };
}
