import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/jobs/utils";
import { runPushReminders } from "@/lib/jobs/push-reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A busy 8 AM sends to everyone in that time zone. Anyone a cut-short run
// misses is picked up by the next hour's run (see runPushReminders).
export const maxDuration = 300;

/**
 * Hourly (vercel.json). Sends the morning reminder push to members for whom
 * it's between 8 and 11:59 AM and who haven't had today's yet. Kept apart from /api/cron/hourly, whose email and bell jobs stay
 * unscheduled (DECISIONS.md "Vercel Hobby-tier cron", "Morning reminder pushes").
 */
export async function GET(req: NextRequest) {
  const unauth = assertCronAuth(req);
  if (unauth) return unauth;
  const result = await runPushReminders(new Date());
  return NextResponse.json({ ok: result.ok, results: [result] });
}
