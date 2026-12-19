import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runDailyReminders } from "@/lib/jobs/daily-reminders";
import { runMissionDayNudges } from "@/lib/jobs/mission-nudges";
import { runDisengagementScan } from "@/lib/jobs/disengagement-scan";
import { runWeekLock } from "@/lib/jobs/week-lock";
import { runMarkMissedMissions } from "@/lib/jobs/mark-missed-missions";
import { runWeeklyDigest } from "@/lib/jobs/digest";
import { runExemplarNovelty } from "@/lib/jobs/exemplar-novelty";
import { runGoalMidpointCheck } from "@/lib/jobs/goal-midpoint-check";
import { runMarkGoalsForReview } from "@/lib/jobs/mark-goals-for-review";
import { runHelpContentAutoRegen } from "@/lib/jobs/help-content-auto-regen";
import { runMissionGoalFit } from "@/lib/jobs/mission-goal-fit";
import { runCoachingDigest } from "@/lib/jobs/coaching-digest";
import { runPushReminders } from "@/lib/jobs/push-reminders";
import { sampleReminders } from "@/lib/push/reminders";
import { sendPush } from "@/lib/push/send";
import { auditLog } from "@/lib/audit";
import { withMainKey } from "@/lib/model-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Morning reminder pushes can take a while for a big time zone, and a run cut
// short leaves members claimed but not sent (see runPushReminders).
export const maxDuration = 300;

/**
 * On-demand job runner for platform admins. Useful in dev and for manual
 * catch-up runs in prod. Requires the caller to be a signed-in platform admin
 * (session-based, not cron-secret).
 *
 * Runs on the main Anthropic key: these jobs act on many members, so the
 * admin's own community key must not pay for them (a job that judges one
 * member's work names him with withMemberKey inside).
 */
export async function POST(req: NextRequest) {
  return withMainKey(() => runJobAsAdmin(req));
}

async function runJobAsAdmin(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { data: row } = await supabase
    .from("users")
    .select("is_platform_admin")
    .eq("id", user.id)
    .maybeSingle();
  if (!(row as { is_platform_admin: boolean } | null)?.is_platform_admin) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const url = new URL(req.url);
  const job = url.searchParams.get("job") ?? "";
  // ?force=1 bypasses time-of-day gates on the two hourly jobs
  // (daily-reminders, mission-nudges) so a platform admin can trigger
  // a full pass from /admin/jobs without waiting for the reminder
  // window. Other jobs ignore the flag.
  const force = url.searchParams.get("force") === "1";
  const now = new Date();

  let result;
  switch (job) {
    case "daily-reminders":
      result = await runDailyReminders(now, { force });
      break;
    case "mission-nudges":
      result = await runMissionDayNudges(now, { force });
      break;
    case "disengagement":
      result = await runDisengagementScan(now);
      break;
    case "week-lock":
      result = await runWeekLock(now);
      break;
    case "mark-missed":
      result = await runMarkMissedMissions(now);
      break;
    case "digest":
      result = await runWeeklyDigest(now);
      break;
    case "exemplar-novelty":
      result = await runExemplarNovelty(now);
      break;
    case "goal-midpoint-check":
      result = await runGoalMidpointCheck(now);
      break;
    case "mark-goals-for-review":
      result = await runMarkGoalsForReview(now);
      break;
    case "mission-goal-fit":
      result = await runMissionGoalFit(now);
      break;
    case "coaching-digest":
      result = await runCoachingDigest(now, { force });
      break;
    case "help-content-auto-regen":
      result = await runHelpContentAutoRegen();
      break;
    // No force here: a manual run reaches only members for whom it's between
    // 8 and 11:59 AM and who haven't had today's reminder, so it catches up a
    // missed or cut-short run but never pushes everyone at once.
    case "push-reminders":
      result = await runPushReminders(now);
      break;
    // One of every reminder push, to the admin running it and nobody else.
    // Logged as "sample", and never counts a failure against his devices.
    case "push-samples": {
      let sent = 0;
      const errors: string[] = [];
      for (const r of sampleReminders()) {
        try {
          const tally = await sendPush(user.id, r.logKind, r.message, undefined, { keepDevices: true });
          sent += tally.sent;
          if (tally.sent === 0) errors.push(`${r.kind}: no device took it (${JSON.stringify(tally)})`);
        } catch (e) {
          errors.push(`${r.kind}: ${(e as Error).message}`);
        }
      }
      result = { job: "push-samples", ok: errors.length === 0, sent, errors };
      break;
    }
    default:
      return NextResponse.json(
        {
          error: "unknown job",
          available: [
            "daily-reminders",
            "mission-nudges",
            "disengagement",
            "week-lock",
            "mark-missed",
            "digest",
            "exemplar-novelty",
            "goal-midpoint-check",
            "mark-goals-for-review",
            "help-content-auto-regen",
            "push-reminders",
            "push-samples",
          ],
        },
        { status: 400 },
      );
  }

  await auditLog({
    actor_user_id: user.id,
    action: "job.manual_run",
    metadata: {
      job,
      force,
      result: result as unknown as Record<string, unknown>,
    },
  });

  return NextResponse.json(result);
}
