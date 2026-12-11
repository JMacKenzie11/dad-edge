import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/jobs/utils";
import { runPushReminders } from "@/lib/jobs/push-reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hourly (vercel.json). Sends the 8 AM reminder push to members for whom it's
 * 8 AM now. Kept apart from /api/cron/hourly, whose email and bell jobs stay
 * unscheduled (DECISIONS.md "Vercel Hobby-tier cron", "Morning reminder pushes").
 */
export async function GET(req: NextRequest) {
  const unauth = assertCronAuth(req);
  if (unauth) return unauth;
  const result = await runPushReminders(new Date());
  return NextResponse.json({ ok: result.ok, results: [result] });
}
