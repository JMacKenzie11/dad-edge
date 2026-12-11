import type { PushMessage } from "./send";
import { localDate, localMonday, resolveEditWindow } from "@/lib/scoring/week";
import { localHour } from "@/lib/jobs/timezones";

/**
 * What the morning reminder says. Pure: the job (src/lib/jobs/push-reminders.ts)
 * works out the facts and this turns them into at most one notification, so a
 * member never gets more than one reminder push a morning.
 *
 *   Sunday, nothing set for next week     → plan next week
 *   Monday, nothing set for this week     → plan this week
 *   missions whose last day was yesterday → mark the ones you did (grouped)
 *   planning and open missions together   → one notification covering both
 *
 * DECISIONS.md "Morning reminder pushes".
 */

export type ReminderKind =
  | "plan_week"
  | "plan_this_week"
  | "open_missions"
  | "plan_week_open_missions"
  | "plan_this_week_open_missions";

export type ReminderInput = {
  /** Today in his time zone, YYYY-MM-DD. */
  today: string;
  isSunday: boolean;
  isMonday: boolean;
  /** He has at least one mission of his own (not a challenge's) set for next week. */
  nextWeekPlanned: boolean;
  /** The same for the week that's under way. */
  thisWeekPlanned: boolean;
  /** His missions whose last day was yesterday and that are still open. */
  openYesterday: { description: string }[];
  /** Monday of the week yesterday falls in. */
  yesterdayMonday: string;
  thisMonday: string;
  nextMonday: string;
};

const MAX_MISSION_CHARS = 60;

/**
 * A mission's words on one line, cut at a word to fit a notification. Counts
 * whole characters, so an emoji is never split, and turns double quotes into
 * single ones, because the notification puts the mission in double quotes.
 */
export function shortMission(description: string): string {
  const flat = description.replace(/\s+/g, " ").trim().replace(/["\u201C\u201D]/g, "'");
  const chars = Array.from(flat);
  if (chars.length <= MAX_MISSION_CHARS) return flat;
  const cut = chars.slice(0, MAX_MISSION_CHARS).join("");
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 20 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:]+$/, "")}…`;
}

function weekUrl(monday: string, thisMonday: string): string {
  return monday === thisMonday ? "/missions" : `/missions?week=${monday}`;
}

export function morningReminder(
  input: ReminderInput,
): { kind: ReminderKind; message: PushMessage } | null {
  const planNext = input.isSunday && !input.nextWeekPlanned;
  const planThis = input.isMonday && !input.thisWeekPlanned;
  const open = input.openYesterday;

  if ((planNext || planThis) && open.length > 0) {
    const rest =
      open.length === 1
        ? "close out the one from yesterday that's still open"
        : `close out the ${open.length} from yesterday that are still open`;
    return planNext
      ? {
          kind: "plan_week_open_missions",
          message: {
            title: "Plan next week.",
            body: `Set your missions for next week, and ${rest}.`,
            url: weekUrl(input.yesterdayMonday, input.thisMonday),
            tag: "reminder-plan-week",
          },
        }
      : {
          kind: "plan_this_week_open_missions",
          message: {
            title: "Plan this week.",
            body: `Set your missions for this week, and ${rest}.`,
            url: weekUrl(input.yesterdayMonday, input.thisMonday),
            tag: "reminder-plan-week",
          },
        };
  }

  if (planNext) {
    return {
      kind: "plan_week",
      message: {
        title: "Plan next week.",
        body: "Set your missions for next week before Monday gets here.",
        url: `/missions?week=${input.nextMonday}`,
        tag: "reminder-plan-week",
      },
    };
  }

  if (planThis) {
    return {
      kind: "plan_this_week",
      message: {
        title: "Plan this week.",
        body: "This week has none of your own missions yet. Take five minutes and set them.",
        url: "/missions",
        tag: "reminder-plan-week",
      },
    };
  }

  if (open.length === 1) {
    return {
      kind: "open_missions",
      message: {
        title: "Did you get it done?",
        body: `"${shortMission(open[0].description)}" was due yesterday. If you did it, mark it complete.`,
        url: weekUrl(input.yesterdayMonday, input.thisMonday),
        tag: "reminder-open-missions",
      },
    };
  }

  if (open.length > 1) {
    return {
      kind: "open_missions",
      message: {
        title: "Did you get them done?",
        body: `${open.length} missions from yesterday are still open. Mark the ones you did.`,
        url: weekUrl(input.yesterdayMonday, input.thisMonday),
        tag: "reminder-open-missions",
      },
    };
  }

  return null;
}

/**
 * One of every reminder, for a platform admin to see on his own devices
 * (/admin/jobs, "Sample reminders (to me)"). Built from morningReminder with
 * made-up facts, so a sample always reads exactly like the real thing. Each
 * gets its own tag, so they stack instead of replacing each other.
 */
export function sampleReminders(): { kind: ReminderKind; logKind: "sample"; message: PushMessage }[] {
  const sunday: ReminderInput = {
    today: "2026-12-13", isSunday: true, isMonday: false, nextWeekPlanned: false, thisWeekPlanned: true,
    openYesterday: [], yesterdayMonday: "2026-12-07", thisMonday: "2026-12-07", nextMonday: "2026-12-14",
  };
  const monday: ReminderInput = {
    ...sunday, today: "2026-12-14", isSunday: false, isMonday: true, thisWeekPlanned: false,
    thisMonday: "2026-12-14", nextMonday: "2026-12-21",
  };
  const wednesday: ReminderInput = { ...monday, today: "2026-12-16", isMonday: false, yesterdayMonday: "2026-12-14" };
  const two = [{ description: "Lift weights for 45 minutes" }, { description: "Take Ava for pancakes" }];
  const inputs: ReminderInput[] = [
    sunday,
    monday,
    { ...wednesday, openYesterday: [{ description: "Take Ava for pancakes before school" }] },
    { ...wednesday, openYesterday: [...two, { description: "Call Dad" }] },
    { ...sunday, openYesterday: two },
    { ...monday, openYesterday: [{ description: "Call Dad" }] },
  ];
  return inputs.map((input, i) => {
    const r = morningReminder(input)!;
    return {
      kind: r.kind,
      // Logged as "sample" so push_log counts of real reminders stay true.
      logKind: "sample" as const,
      message: { ...r.message, title: `Sample: ${r.message.title}`, tag: `reminder-sample-${i + 1}` },
    };
  });
}

/** The local hour the morning reminder goes out. */
export const REMINDER_HOUR = 8;
/**
 * The last local hour a run still sends that morning's reminder to a member
 * who hasn't had it: a run cut short at 8 AM, or a missed cron, is caught up
 * by the next one. After this, the day's reminder is dropped.
 */
export const REMINDER_LAST_HOUR = 11;

/** YYYY-MM-DD plus n days, in plain calendar arithmetic (no time zone). */
export function addDaysISO(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export type ReminderClock = {
  hour: number;
  today: string;
  isSunday: boolean;
  isMonday: boolean;
  yesterday: string;
  yesterdayMonday: string;
  thisMonday: string;
  /** Sunday that ends the week under way. */
  thisSunday: string;
  nextMonday: string;
  nextSunday: string;
  /** Yesterday's week can still be changed, so its missions can still be completed. */
  yesterdayEditable: boolean;
};

/**
 * The dates the job needs for one member, from the moment and his
 * community's time zone and edit grace (the same window /missions uses).
 */
export function reminderClock(now: Date, timezone: string, graceDays: number): ReminderClock {
  const today = localDate(now, timezone);
  const thisMonday = localMonday(now, timezone);
  const yesterday = addDaysISO(today, -1);
  const nextMonday = addDaysISO(thisMonday, 7);
  return {
    hour: localHour(now, timezone),
    today,
    isSunday: new Date(`${today}T00:00:00Z`).getUTCDay() === 0,
    isMonday: today === thisMonday,
    yesterday,
    yesterdayMonday: today === thisMonday ? addDaysISO(thisMonday, -7) : thisMonday,
    thisMonday,
    thisSunday: addDaysISO(thisMonday, 6),
    nextMonday,
    nextSunday: addDaysISO(nextMonday, 6),
    yesterdayEditable: yesterday >= resolveEditWindow(now, timezone, graceDays).earliest,
  };
}
