import { describe, expect, it } from "vitest";
import { addDaysISO, morningReminder, reminderClock, sampleReminders, shortMission, type ReminderInput } from "./reminders";

// Sunday 2026-12-13: this week runs Mon 12-07 to Sun 12-13, next week starts 12-14.
const sunday: ReminderInput = {
  today: "2026-12-13",
  isSunday: true,
  isMonday: false,
  nextWeekPlanned: false,
  thisWeekPlanned: true,
  openYesterday: [],
  yesterdayMonday: "2026-12-07",
  thisMonday: "2026-12-07",
  nextMonday: "2026-12-14",
};

// Monday 2026-12-14: yesterday (Sunday) belongs to last week.
const monday: ReminderInput = {
  today: "2026-12-14",
  isSunday: false,
  isMonday: true,
  nextWeekPlanned: false,
  thisWeekPlanned: true,
  openYesterday: [],
  yesterdayMonday: "2026-12-07",
  thisMonday: "2026-12-14",
  nextMonday: "2026-12-21",
};

// Wednesday 2026-12-16: yesterday is in this week.
const wednesday: ReminderInput = { ...monday, today: "2026-12-16", isMonday: false, yesterdayMonday: "2026-12-14" };

const NO_DASHES = /[–—]/;

describe("morningReminder", () => {
  it("reminds him on Sunday to plan next week, and opens next week", () => {
    const r = morningReminder(sunday);
    expect(r?.kind).toBe("plan_week");
    expect(r?.message.title).toBe("Plan next week.");
    expect(r?.message.url).toBe("/missions?week=2026-12-14");
  });

  it("says nothing on Sunday once next week has a mission", () => {
    expect(morningReminder({ ...sunday, nextWeekPlanned: true })).toBeNull();
  });

  it("never sends the planning reminder on another day", () => {
    expect(morningReminder({ ...wednesday, nextWeekPlanned: false })).toBeNull();
  });

  it("names the one mission still open from yesterday", () => {
    const r = morningReminder({ ...wednesday, openYesterday: [{ description: "Take Ava for pancakes" }] });
    expect(r?.kind).toBe("open_missions");
    expect(r?.message.body).toContain("Take Ava for pancakes");
    expect(r?.message.url).toBe("/missions");
  });

  it("groups several open missions into one notification with a count", () => {
    const r = morningReminder({
      ...wednesday,
      openYesterday: [{ description: "One" }, { description: "Two" }, { description: "Three" }],
    });
    expect(r?.kind).toBe("open_missions");
    expect(r?.message.body).toContain("3 missions");
    expect(r?.message.body).not.toContain("One");
  });

  it("opens last week when yesterday was in it", () => {
    const r = morningReminder({ ...monday, openYesterday: [{ description: "Lift for 45 minutes" }] });
    expect(r?.message.url).toBe("/missions?week=2026-12-07");
  });

  it("folds both into one notification on Sunday", () => {
    const r = morningReminder({ ...sunday, openYesterday: [{ description: "A" }, { description: "B" }] });
    expect(r?.kind).toBe("plan_week_open_missions");
    expect(r?.message.title).toBe("Plan next week.");
    expect(r?.message.body).toContain("2 from yesterday");
    expect(r?.message.url).toBe("/missions");
  });

  it("sends only the open-missions reminder on a Sunday he's already planned", () => {
    const r = morningReminder({ ...sunday, nextWeekPlanned: true, openYesterday: [{ description: "A walk" }] });
    expect(r?.kind).toBe("open_missions");
  });

  it("reminds him on Monday to plan the week that just started, when it has none of his missions", () => {
    const r = morningReminder({ ...monday, thisWeekPlanned: false });
    expect(r?.kind).toBe("plan_this_week");
    expect(r?.message.title).toBe("Plan this week.");
    // Challenge missions don't count, so never claim he has none at all.
    expect(r?.message.body).toContain("your own");
    expect(r?.message.url).toBe("/missions");
  });

  it("says nothing on Monday once this week has a mission", () => {
    expect(morningReminder({ ...monday, thisWeekPlanned: true })).toBeNull();
  });

  it("never sends the this-week reminder on another day", () => {
    expect(morningReminder({ ...wednesday, thisWeekPlanned: false })).toBeNull();
  });

  it("folds Monday's planning and Sunday's open missions into one notification", () => {
    const r = morningReminder({ ...monday, thisWeekPlanned: false, openYesterday: [{ description: "Call Dad" }] });
    expect(r?.kind).toBe("plan_this_week_open_missions");
    expect(r?.message.title).toBe("Plan this week.");
    expect(r?.message.body).toContain("the one from yesterday");
    // Yesterday's open mission is in last week, so that's the week to open.
    expect(r?.message.url).toBe("/missions?week=2026-12-07");
  });

  it("says nothing when there's nothing to say", () => {
    expect(morningReminder(wednesday)).toBeNull();
  });

  it("keeps every message free of dashes and gives each kind its own tag", () => {
    const cases = [
      morningReminder(sunday),
      morningReminder({ ...wednesday, openYesterday: [{ description: "x mission" }] }),
      morningReminder({ ...wednesday, openYesterday: [{ description: "a" }, { description: "b" }] }),
      morningReminder({ ...sunday, openYesterday: [{ description: "a" }] }),
    ];
    for (const r of cases) {
      expect(r).not.toBeNull();
      expect(r!.message.title + r!.message.body).not.toMatch(NO_DASHES);
      expect(r!.message.tag).toMatch(/^reminder-/);
    }
  });
});

describe("sampleReminders", () => {
  it("has one of every reminder, each with its own tag so none replaces another", () => {
    const samples = sampleReminders();
    expect(new Set(samples.map((s) => s.kind))).toEqual(
      new Set(["plan_week", "plan_this_week", "open_missions", "plan_week_open_missions", "plan_this_week_open_missions"]),
    );
    expect(samples.filter((s) => s.kind === "open_missions")).toHaveLength(2);
    expect(new Set(samples.map((s) => s.message.tag)).size).toBe(samples.length);
    for (const s of samples) expect(s.message.title.startsWith("Sample: ")).toBe(true);
    // The real kind is shown in the title; push_log gets "sample", never a reminder kind.
    for (const s of samples) expect(s.logKind).toBe("sample");
  });
});

describe("shortMission", () => {
  it("keeps a short mission whole", () => {
    expect(shortMission("Walk the dog")).toBe("Walk the dog");
  });

  it("cuts a long mission at a word and marks the cut", () => {
    const long = "Spend fifteen minutes with Sarah after the kids are in bed, phones in the other room, and ask about her week";
    const s = shortMission(long);
    expect(s.length).toBeLessThanOrEqual(61);
    expect(s.endsWith("…")).toBe(true);
    expect(long.startsWith(s.slice(0, -1))).toBe(true);
  });

  it("never cuts an emoji in half", () => {
    const s = shortMission(`${"x".repeat(59)}\u{1F4AA}${"y".repeat(10)}`);
    expect(s).toBe(`${"x".repeat(59)}\u{1F4AA}…`);
    expect(s).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("swaps double quotes inside a mission for single ones, so the quoting stays clean", () => {
    expect(shortMission('Call "Dad" on Sunday')).toBe("Call 'Dad' on Sunday");
  });

  it("puts a mission written over several lines on one line", () => {
    expect(shortMission("Lift\n\nweights   today")).toBe("Lift weights today");
  });
});

describe("reminderClock", () => {
  it("reads Sunday 8 AM in Chicago and points at next week", () => {
    // 14:00 UTC is 08:00 CST.
    const c = reminderClock(new Date("2026-12-13T14:00:00Z"), "America/Chicago", 3);
    expect(c).toMatchObject({
      hour: 8,
      today: "2026-12-13",
      isSunday: true,
      isMonday: false,
      thisSunday: "2026-12-13",
      yesterday: "2026-12-12",
      yesterdayMonday: "2026-12-07",
      thisMonday: "2026-12-07",
      nextMonday: "2026-12-14",
      nextSunday: "2026-12-20",
      yesterdayEditable: true,
    });
  });

  it("puts Monday's yesterday in last week", () => {
    const c = reminderClock(new Date("2026-12-14T14:00:00Z"), "America/Chicago", 3);
    expect(c.isSunday).toBe(false);
    expect(c.isMonday).toBe(true);
    expect(c.yesterday).toBe("2026-12-13");
    expect(c.yesterdayMonday).toBe("2026-12-07");
    expect(c.yesterdayEditable).toBe(true);
  });

  it("knows yesterday's week is locked when the community gives no grace", () => {
    const c = reminderClock(new Date("2026-12-14T14:00:00Z"), "America/Chicago", 0);
    expect(c.yesterdayEditable).toBe(false);
  });

  it("throws on a time zone name it can't read, for the job to skip that member", () => {
    expect(() => reminderClock(new Date("2026-12-13T14:00:00Z"), "Central", 3)).toThrow();
  });

  it("uses the member's own time zone, not the server's", () => {
    // 21:00 UTC Saturday is 08:00 Sunday in Sydney (UTC+11 in December).
    const c = reminderClock(new Date("2026-12-12T21:00:00Z"), "Australia/Sydney", 3);
    expect(c.hour).toBe(8);
    expect(c.today).toBe("2026-12-13");
    expect(c.isSunday).toBe(true);
  });

  it("adds days across a month end", () => {
    expect(addDaysISO("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDaysISO("2026-03-01", -1)).toBe("2026-02-28");
  });
});
