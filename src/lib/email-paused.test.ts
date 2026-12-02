import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as email from "./email";

/**
 * Automatic emails are paused (Jason, 2026-12-02: "Just stop them all
 * for now"). None of them reaches Resend; account emails still do.
 */
describe("automatic emails paused", () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "x" }), { status: 200 }));
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockClear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const automatic: Array<[string, () => Promise<unknown>]> = [
    ["daily reminder", () => email.sendDailyReminderEmail({ to: "a@b.c", firstName: "A", weekTotal: 1, streak: 1 })],
    ["mission day", () => email.sendMissionDayNudgeEmail({ to: "a@b.c", firstName: "A", missionDescription: "m" })],
    ["gone quiet", () => email.sendDisengagementEmail({ to: "a@b.c", firstName: "A", daysSince: 3, tone: "gentle" })],
    ["14 days silent", () => email.sendLeaderDisengagementAlert({ to: "a@b.c", memberName: "M", daysSince: 14, communityName: "C" })],
    ["week locks", () => email.sendWeekCloseEmail({ to: "a@b.c", firstName: "A", weekTotal: 1, daysUnlogged: 2, locksAt: "Thu" })],
    ["digest", () => email.sendDigestEmail({ to: "a@b.c", communityName: "C", weekStart: "w", htmlBody: "", textBody: "" })],
    ["coaching", () => email.sendCoachingDigestEmail({ to: "a@b.c", firstName: "A", communities: [] })],
  ];

  it.each(automatic)("%s sends nothing", async (_, run) => {
    const res = await run();
    expect(res).toMatchObject({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("account emails still send", async () => {
    await email.sendMembershipActiveEmail({ to: "a@b.c", firstName: "A", communityName: "C", returning: false, signInUrl: "https://x/login" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
