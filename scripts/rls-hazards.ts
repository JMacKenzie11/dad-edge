/**
 * Permission probes: run the database's row-level security as real members
 * and check what each can and can't read or write.
 *
 *   npm run rls:hazards                              all probes, dev database
 *   npm run rls:hazards -- --pending supabase/migrations/<file>.sql
 *                                                    apply an unlanded migration first
 *   npm run rls:hazards -- --json                    machine-readable results
 *
 * Local only, never in CI: it needs a Supabase management login and the
 * shared dev database. It refuses to run unless the CLI is linked to a dev
 * project (checked by project id, scripts/lib/supabase-cli.ts).
 *
 * How it stays honest:
 *   - Everything happens inside ONE transaction that ends by raising its
 *     results as an error, so it always rolls back. Fixtures, the pending
 *     migration and every probe's writes are gone when it returns.
 *   - Each probe runs as the `authenticated` role with JWT claims for a real
 *     (fixture) user, exactly as a browser session would.
 *   - Write probes come in pairs: the write a member must be able to make,
 *     and one the same member must be refused.
 *   - A zero only passes beside a control: every "can't see it" probe also
 *     counts the rows as the table owner, and fails if that count is zero.
 *   - Self-check: each run plants a deliberately wrong policy on a scratch
 *     table and asserts the probe sees the leak. If it doesn't, the checker
 *     is broken and the whole run fails, so "all green" can't come from a
 *     probe that can no longer see anything.
 *
 * Rule (CLAUDE.md): a permission widening ships with its policy change and
 * a probe here in the same PR, shown red before the fix. See
 * docs/failure-modes.md FM-6 for why.
 */
import { randomUUID } from "node:crypto";
import { ONBOARDING_STEPS_TOTAL } from "../src/lib/onboarding/steps";
import { readFileSync } from "node:fs";
import { isEntryPoint } from "./lib/entry";
import { assertLinkedDev, runLinkedSql } from "./lib/supabase-cli";

export type Who = "alice" | "bob" | "carol" | "dave" | "erin";

/** The database role a probe runs as. "owner" runs with no switch (for testing functions the API can't reach). */
export type ProbeRole = "authenticated" | "mcp_assistant" | "owner";

export type Probe =
  | {
      id: string;
      what: string;
      kind: "read";
      as: Who;
      role?: ProbeRole;
      /** select count(*) as the member */
      sql: string;
      /** the same rows counted as the table owner (must be > 0 for "zero") */
      control: string;
      expect: "zero" | "some";
    }
  | {
      id: string;
      what: string;
      kind: "write";
      as: Who;
      role?: ProbeRole;
      sql: string;
      expect: "allow" | "refuse";
      /** for refusals that must come from a specific rule */
      detail?: RegExp;
    };

export type Observation = {
  id: string;
  outcome: "count" | "ok" | "error";
  n?: number;
  control?: number;
  rows?: number;
  err?: string;
  detail?: string;
};

// ---------------------------------------------------------------------------
// The probes
// ---------------------------------------------------------------------------
//
// Fixtures (all inside the rolled-back transaction):
//   alice, bob: members of community A.   carol: leader of community B.
//   dave: leader of community A.
//   alice has a domain mission next week, a check-in, a reflection, a
//   partner profile and a goal. Courses: open (published, all
//   communities), draft (unpublished), onlyB (published, community B),
//   each sectioned, with one section holding its one lesson.
//   One object in the private lesson-files bucket.
//   A challenge in community A (Vitality, Mon/Wed/Fri, two a week, started
//   three weeks ago) that bob has joined; alice hasn't. bob has its
//   missions for last week (open) and the week before (locked by the
//   community, with Monday ticked).

const NEXT_MON = "date_trunc('week', current_date + 7)::date";
const LAST_MON = "date_trunc('week', current_date - 7)::date";
const LOCKED_MON = "date_trunc('week', current_date - 14)::date";

export const PROBES: Probe[] = [
  // Self-check controls: the scratch tables are created by the harness.
  { id: "CTRL-leak", what: "planted wrong policy: bob reads alice's scratch row (MUST leak)", kind: "read", as: "bob",
    sql: "select count(*) from public.zz_probe_leaky where owner = :alice", control: "select count(*) from public.zz_probe_leaky where owner = :alice", expect: "some" },
  { id: "CTRL-tight", what: "correct policy: bob can't read alice's scratch row", kind: "read", as: "bob",
    sql: "select count(*) from public.zz_probe_tight where owner = :alice", control: "select count(*) from public.zz_probe_tight where owner = :alice", expect: "zero" },

  // Missions: self + community-mates read; only self writes.
  { id: "M1", what: "carol (other community) can't read alice's missions", kind: "read", as: "carol",
    sql: "select count(*) from public.missions where user_id = :alice", control: "select count(*) from public.missions where user_id = :alice", expect: "zero" },
  { id: "M2", what: "bob (same community) can read alice's missions", kind: "read", as: "bob",
    sql: "select count(*) from public.missions where user_id = :alice", control: "select count(*) from public.missions where user_id = :alice", expect: "some" },
  { id: "M3", what: "alice can edit her own mission", kind: "write", as: "alice",
    sql: `update public.missions set description = 'Call her at lunch, edited' where user_id = :alice and target_date >= ${NEXT_MON}`, expect: "allow" },
  { id: "M4", what: "bob can't edit alice's mission", kind: "write", as: "bob",
    sql: "update public.missions set description = 'hijacked' where user_id = :alice", expect: "refuse" },
  { id: "M5", what: "alice can add a second Bond mission next week", kind: "write", as: "alice",
    sql: `insert into public.missions (user_id, community_id, description, pillar_code, target_date, target_dates, created_by) values (:alice, :commA, 'Book date night', 'B', ${NEXT_MON} + 2, array[${NEXT_MON} + 2], 'user')`, expect: "allow" },
  { id: "M6", what: "alice can't add a third Bond mission next week (weekly cap)", kind: "write", as: "alice",
    sql: `insert into public.missions (user_id, community_id, description, pillar_code, target_date, target_dates, created_by) values (:alice, :commA, 'Write her a note', 'B', ${NEXT_MON} + 3, array[${NEXT_MON} + 3], 'user')`, expect: "refuse", detail: /mission_cap:domain:B/ },
  { id: "M7", what: "alice can't create a mission for bob", kind: "write", as: "alice",
    sql: `insert into public.missions (user_id, community_id, description, pillar_code, target_date, target_dates, created_by) values (:bob, :commA, 'Not his to set', 'R', ${NEXT_MON} + 1, array[${NEXT_MON} + 1], 'user')`, expect: "refuse" },

  // Locked weeks: he can look back at them but not change them
  // (DECISIONS.md "Past mission weeks"). Community A locks a week 8 days
  // after it ends in the fixtures, so last week is always open and the
  // week before is always locked.
  { id: "ML1", what: "alice can still see her mission from a locked week", kind: "read", as: "alice",
    sql: `select count(*) from public.missions where user_id = :alice and target_date = ${LOCKED_MON} + 1`, control: `select count(*) from public.missions where user_id = :alice and target_date = ${LOCKED_MON} + 1`, expect: "some" },
  { id: "ML2", what: "alice can't reword a mission in a locked week", kind: "write", as: "alice",
    sql: `update public.missions set description = 'Rewritten after the fact' where user_id = :alice and target_date = ${LOCKED_MON} + 1`, expect: "refuse", detail: /mission_week_locked/ },
  { id: "ML3", what: "alice can't complete a mission in a locked week", kind: "write", as: "alice",
    sql: `update public.missions set status = 'completed', completed_at = now() where user_id = :alice and target_date = ${LOCKED_MON} + 1`, expect: "refuse", detail: /mission_week_locked/ },
  { id: "ML4", what: "alice can't delete a mission in a locked week", kind: "write", as: "alice",
    sql: `delete from public.missions where user_id = :alice and target_date = ${LOCKED_MON} + 1`, expect: "refuse", detail: /mission_week_locked/ },
  { id: "ML5", what: "alice can't add a mission to a locked week", kind: "write", as: "alice",
    sql: `insert into public.missions (user_id, community_id, description, pillar_code, target_date, target_dates, created_by) values (:alice, :commA, 'Backdated to look good', 'E', ${LOCKED_MON} + 2, array[${LOCKED_MON} + 2], 'user')`, expect: "refuse", detail: /mission_week_locked/ },
  { id: "ML6", what: "alice can't move next week's mission into a locked week", kind: "write", as: "alice",
    sql: `update public.missions set target_date = ${LOCKED_MON} + 1, target_dates = array[${LOCKED_MON} + 1] where user_id = :alice and target_date >= ${NEXT_MON}`, expect: "refuse", detail: /mission_week_locked/ },
  { id: "ML7", what: "alice can still change a mission last week while it's open", kind: "write", as: "alice",
    sql: `update public.missions set description = 'Lift four times, done Sunday' where user_id = :alice and target_date = ${LAST_MON} + 2`, expect: "allow" },

  // Check-ins: self + community-mates read; only self writes.
  { id: "C1", what: "carol can't read alice's check-ins", kind: "read", as: "carol",
    sql: "select count(*) from public.daily_checkins where user_id = :alice", control: "select count(*) from public.daily_checkins where user_id = :alice", expect: "zero" },
  { id: "C2", what: "alice can log her own check-in", kind: "write", as: "alice",
    sql: "insert into public.daily_checkins (user_id, date, pillar_code, value) values (:alice, current_date - 1, 'R', 1)", expect: "allow" },
  { id: "C3", what: "alice can't log a check-in for bob", kind: "write", as: "alice",
    sql: "insert into public.daily_checkins (user_id, date, pillar_code, value) values (:bob, current_date, 'B', 1)", expect: "refuse" },

  // Reflections, partner profile: self only, even for community-mates.
  { id: "F1", what: "bob can't read alice's reflections", kind: "read", as: "bob",
    sql: "select count(*) from public.daily_reflections where user_id = :alice", control: "select count(*) from public.daily_reflections where user_id = :alice", expect: "zero" },
  { id: "F2", what: "alice can edit her own reflection", kind: "write", as: "alice",
    sql: "update public.daily_reflections set wins = 'Called her at lunch' where user_id = :alice", expect: "allow" },
  { id: "F3", what: "bob can't delete alice's reflection", kind: "write", as: "bob",
    sql: "delete from public.daily_reflections where user_id = :alice", expect: "refuse" },
  { id: "P1", what: "bob can't read alice's partner profile", kind: "read", as: "bob",
    sql: "select count(*) from public.partner_profiles where user_id = :alice", control: "select count(*) from public.partner_profiles where user_id = :alice", expect: "zero" },

  // Goals: self (and the member's leader) read; only self writes.
  { id: "G1", what: "bob (member, not leader) can't read alice's goals", kind: "read", as: "bob",
    sql: "select count(*) from public.quarterly_goals where user_id = :alice", control: "select count(*) from public.quarterly_goals where user_id = :alice", expect: "zero" },
  { id: "G2", what: "alice can set a third goal (no cap)", kind: "write", as: "alice",
    sql: "insert into public.quarterly_goals (user_id, quarter_start, focus_area, desired_end_state, status, source) values (:alice, date_trunc('quarter', current_date)::date, 'R', 'Home for bedtime five nights a week', 'active', 'user')", expect: "allow" },
  { id: "G3", what: "alice can't set a goal for bob", kind: "write", as: "alice",
    sql: "insert into public.quarterly_goals (user_id, quarter_start, focus_area, desired_end_state, status, source) values (:bob, date_trunc('quarter', current_date)::date, 'R', 'Not his', 'active', 'user')", expect: "refuse" },

  // Messaging: threads only between members of a shared community (FM-6).
  { id: "T1", what: "alice can open a thread with bob (same community)", kind: "write", as: "alice",
    sql: "insert into public.message_threads (participant_a, participant_b) values (least(:alice, :bob), greatest(:alice, :bob))", expect: "allow" },
  { id: "T2", what: "alice can't open a thread with carol (other community)", kind: "write", as: "alice",
    sql: "insert into public.message_threads (participant_a, participant_b) values (least(:alice, :carol), greatest(:alice, :carol))", expect: "refuse" },

  // Resource Library.
  { id: "R1", what: "alice can't see the draft course", kind: "read", as: "alice",
    sql: "select count(*) from public.courses where id = :draft", control: "select count(*) from public.courses where id = :draft", expect: "zero" },
  { id: "R2", what: "alice can't see community B's course", kind: "read", as: "alice",
    sql: "select count(*) from public.courses where id = :onlyB", control: "select count(*) from public.courses where id = :onlyB", expect: "zero" },
  { id: "R3", what: "carol can see community B's course", kind: "read", as: "carol",
    sql: "select count(*) from public.courses where id = :onlyB", control: "select count(*) from public.courses where id = :onlyB", expect: "some" },
  { id: "R4", what: "alice can complete a lesson in the open course", kind: "write", as: "alice",
    sql: "insert into public.lesson_completions (user_id, lesson_id) values (:alice, :openLesson)", expect: "allow" },
  { id: "R5", what: "alice can't complete a draft lesson", kind: "write", as: "alice",
    sql: "insert into public.lesson_completions (user_id, lesson_id) values (:alice, :draftLesson)", expect: "refuse" },
  { id: "R6", what: "alice can't record a completion for bob", kind: "write", as: "alice",
    sql: "insert into public.lesson_completions (user_id, lesson_id) values (:bob, :openLesson)", expect: "refuse" },
  { id: "R7", what: "alice can't publish a course", kind: "write", as: "alice",
    sql: "update public.courses set is_published = true where id = :draft", expect: "refuse" },
  { id: "R8", what: "alice can't see any object in the private PDF bucket", kind: "read", as: "alice",
    sql: "select count(*) from storage.objects where bucket_id = 'lesson-files' and name like 'zz-probe/%'", control: "select count(*) from storage.objects where bucket_id = 'lesson-files' and name like 'zz-probe/%'", expect: "zero" },
  { id: "R9", what: "alice can't put a file in the private PDF bucket", kind: "write", as: "alice",
    sql: "insert into storage.objects (bucket_id, name) values ('lesson-files', 'zz-probe/planted.pdf')", expect: "refuse" },

  // Course sections: readable exactly where the course is; admin-only writes.
  { id: "S1", what: "alice can see the open course's sections", kind: "read", as: "alice",
    sql: "select count(*) from public.course_sections where course_id = :open", control: "select count(*) from public.course_sections where course_id = :open", expect: "some" },
  { id: "S2", what: "alice can't see the draft course's sections", kind: "read", as: "alice",
    sql: "select count(*) from public.course_sections where course_id = :draft", control: "select count(*) from public.course_sections where course_id = :draft", expect: "zero" },
  { id: "S3", what: "alice can't see community B's course sections", kind: "read", as: "alice",
    sql: "select count(*) from public.course_sections where course_id = :onlyB", control: "select count(*) from public.course_sections where course_id = :onlyB", expect: "zero" },
  { id: "S4", what: "alice can't add a section to a course", kind: "write", as: "alice",
    sql: "insert into public.course_sections (course_id, title, sort_order) values (:open, 'Planted', 9)", expect: "refuse" },
  { id: "S5", what: "alice can't rename a section", kind: "write", as: "alice",
    sql: "update public.course_sections set title = 'Renamed' where course_id = :open", expect: "refuse" },
  { id: "S6", what: "alice can't switch a course's sections off", kind: "write", as: "alice",
    sql: "select public.set_course_sections(:open, false)", expect: "refuse" },

  // Stripe billing: a man's payment status is his own and the admins'.
  // Community-mates read each other's memberships, so billing has its own table.
  { id: "B1", what: "alice can read her own billing row", kind: "read", as: "alice",
    sql: "select count(*) from public.membership_billing where user_id = :alice", control: "select count(*) from public.membership_billing where user_id = :alice", expect: "some" },
  { id: "B2", what: "bob (same community) can't read alice's billing row", kind: "read", as: "bob",
    sql: "select count(*) from public.membership_billing where user_id = :alice", control: "select count(*) from public.membership_billing where user_id = :alice", expect: "zero" },
  { id: "B3", what: "alice can't clear her own failed payment", kind: "write", as: "alice",
    sql: "update public.membership_billing set status = 'active', payment_failed_at = null where user_id = :alice", expect: "refuse" },
  { id: "B4", what: "bob can't give himself a billing row", kind: "write", as: "bob",
    sql: "insert into public.membership_billing (membership_id, user_id, community_id, stripe_customer_id, stripe_subscription_id, status) select id, user_id, community_id, 'cus_planted', 'sub_planted', 'active' from public.memberships where user_id = :bob", expect: "refuse" },
  // stripe_events has no grants at all, so even reading it is an error.
  { id: "B5", what: "alice can't read Stripe's event log", kind: "write", as: "alice",
    sql: "select count(*) from public.stripe_events where id like 'evt_zzprobe%'", expect: "refuse" },

  // Challenges: the community reads them; its leaders (and admins) set them.
  { id: "CH1", what: "bob can read community A's challenge", kind: "read", as: "bob",
    sql: "select count(*) from public.challenges where id = :chA", control: "select count(*) from public.challenges where id = :chA", expect: "some" },
  { id: "CH2", what: "carol (other community) can't read community A's challenge", kind: "read", as: "carol",
    sql: "select count(*) from public.challenges where id = :chA", control: "select count(*) from public.challenges where id = :chA", expect: "zero" },
  { id: "CH3", what: "alice (member) can't create a challenge", kind: "write", as: "alice",
    sql: "insert into public.challenges (community_id, name, pillar_code, mission_description, days, target, starts_on, ends_on) values (:commA, 'Planted', 'B', 'Call her every lunch', array[1]::smallint[], 1, current_date, current_date + 7)", expect: "refuse" },
  { id: "CH4", what: "carol (leader of B) can create a challenge in B", kind: "write", as: "carol",
    sql: "insert into public.challenges (community_id, name, pillar_code, mission_description, days, target, starts_on, ends_on) values (:commB, 'Lights out', 'V', 'In bed by 10pm', array[1,2,3,4,5]::smallint[], 4, current_date, current_date + 28)", expect: "allow" },
  { id: "CH5", what: "carol can't create a challenge in community A", kind: "write", as: "carol",
    sql: "insert into public.challenges (community_id, name, pillar_code, mission_description, days, target, starts_on, ends_on) values (:commA, 'Not hers', 'V', 'In bed by 10pm', array[1]::smallint[], 1, current_date, current_date + 7)", expect: "refuse" },
  { id: "CH6", what: "alice can't rename community A's challenge", kind: "write", as: "alice",
    sql: "update public.challenges set name = 'Hijacked' where id = :chA", expect: "refuse" },
  { id: "CH7", what: "alice can't plant a challenge mission without joining (it would skip the weekly cap)", kind: "write", as: "alice",
    sql: "insert into public.missions (user_id, community_id, description, pillar_code, target_date, target_dates, created_by, challenge_id) select :alice, :commA, 'Walk 10 km before work', 'V', d, array[d], 'user', :chA from (select (date_trunc('week', current_date + 7)::date + 2) as d) x", expect: "refuse", detail: /challenge_not_joined/ },
  { id: "CH8", what: "alice can join community A's challenge", kind: "write", as: "alice",
    sql: "select public.join_challenge(:chA)", expect: "allow" },
  { id: "CH9", what: "joining gave alice her challenge missions", kind: "read", as: "alice",
    sql: "select count(*) from public.missions where user_id = :alice and challenge_id = :chA", control: "select count(*) from public.missions where user_id = :alice and challenge_id = :chA", expect: "some" },
  { id: "CH10", what: "alice can't move her challenge mission onto other days", kind: "write", as: "alice",
    sql: "update public.missions set target_dates = target_dates || (target_date - 1) where user_id = :alice and challenge_id = :chA", expect: "refuse", detail: /challenge_mission_locked/ },
  { id: "CH11", what: "alice can see bob is in the challenge (the board)", kind: "read", as: "alice",
    sql: "select count(*) from public.challenge_participants where challenge_id = :chA and user_id = :bob", control: "select count(*) from public.challenge_participants where challenge_id = :chA and user_id = :bob", expect: "some" },
  { id: "CH12", what: "carol can't see who's in community A's challenge", kind: "read", as: "carol",
    sql: "select count(*) from public.challenge_participants where challenge_id = :chA", control: "select count(*) from public.challenge_participants where challenge_id = :chA", expect: "zero" },
  { id: "CH13", what: "alice can't take bob out of the challenge", kind: "write", as: "alice",
    sql: "update public.challenge_participants set status = 'left' where user_id = :bob", expect: "refuse" },
  { id: "CH14", what: "alice can't tick a challenge day that hasn't come yet", kind: "write", as: "alice",
    sql: `update public.missions set done_dates = target_dates[1:1] where user_id = :alice and challenge_id = :chA and target_date >= ${NEXT_MON}`, expect: "refuse", detail: /challenge_tick_future/ },
  { id: "CH15", what: "alice can't COMPLETE a challenge mission without ticking its days", kind: "write", as: "alice",
    sql: `update public.missions set status = 'completed', completed_at = now() where user_id = :alice and challenge_id = :chA and target_date >= ${NEXT_MON}`, expect: "refuse", detail: /challenge_needs_days/ },
  { id: "CH16", what: "alice can't tick days on a regular mission", kind: "write", as: "alice",
    sql: "update public.missions set done_dates = array[target_date] where user_id = :alice and challenge_id is null", expect: "refuse", detail: /challenge_tick_invalid/ },
  // Ticking runs until the community locks the week; a week completed by
  // ticks isn't late.
  { id: "CH17", what: "bob can tick last Monday and Wednesday", kind: "write", as: "bob",
    sql: `update public.missions set done_dates = target_dates[1:2] where user_id = :bob and challenge_id = :chA and target_date = ${LAST_MON} + 4`, expect: "allow" },
  { id: "CH18", what: "two ticks completed last week's mission, not logged as late", kind: "read", as: "bob",
    sql: `select count(*) from public.missions where user_id = :bob and challenge_id = :chA and target_date = ${LAST_MON} + 4 and status = 'completed' and not completed_late`,
    control: `select count(*) from public.missions where user_id = :bob and challenge_id = :chA and target_date = ${LAST_MON} + 4`, expect: "some" },
  { id: "CH19", what: "bob can't tick a day in a week the community has locked", kind: "write", as: "bob",
    sql: `update public.missions set done_dates = target_dates[1:2] where user_id = :bob and challenge_id = :chA and target_date = ${LOCKED_MON} + 4`, expect: "refuse", detail: /challenge_tick_locked/ },
  { id: "CH20", what: "bob can't untick a day in a locked week", kind: "write", as: "bob",
    sql: `update public.missions set done_dates = '{}' where user_id = :bob and challenge_id = :chA and target_date = ${LOCKED_MON} + 4`, expect: "refuse", detail: /challenge_tick_locked/ },
  { id: "CH21", what: "bob can untick last Wednesday while the week is open", kind: "write", as: "bob",
    sql: `update public.missions set done_dates = target_dates[1:1] where user_id = :bob and challenge_id = :chA and target_date = ${LAST_MON} + 4`, expect: "allow" },
  // Coaching: fit calls, reach-out notes and digest sends are server-only.
  // No browser session reads or writes them: not the man, not a
  // community-mate, not even his leader (the pages read them with the
  // service role after the leader check). DECISIONS.md "Coaching view".
  { id: "CO1", what: "alice can't read the fit calls on her own missions", kind: "read", as: "alice",
    sql: "select count(*) from public.mission_goal_fit f join public.missions m on m.id = f.mission_id where m.user_id = :alice", control: "select count(*) from public.mission_goal_fit f join public.missions m on m.id = f.mission_id where m.user_id = :alice", expect: "zero" },
  { id: "CO2", what: "bob (same community) can't read alice's fit calls", kind: "read", as: "bob",
    sql: "select count(*) from public.mission_goal_fit f join public.missions m on m.id = f.mission_id where m.user_id = :alice", control: "select count(*) from public.mission_goal_fit f join public.missions m on m.id = f.mission_id where m.user_id = :alice", expect: "zero" },
  { id: "CO3", what: "dave (her leader) can't read fit calls from a browser session", kind: "read", as: "dave",
    sql: "select count(*) from public.mission_goal_fit", control: "select count(*) from public.mission_goal_fit f join public.missions m on m.id = f.mission_id where m.user_id = :alice", expect: "zero" },
  { id: "CO4", what: "alice can't write a fit call on her own mission", kind: "write", as: "alice",
    sql: "update public.mission_goal_fit set verdict = 'moves_it' where mission_id in (select id from public.missions where user_id = :alice)", expect: "refuse" },
  { id: "CO5", what: "alice can't read the reach-out notes about her", kind: "read", as: "alice",
    sql: "select count(*) from public.coaching_followups where member_user_id = :alice", control: "select count(*) from public.coaching_followups where member_user_id = :alice", expect: "zero" },
  { id: "CO6", what: "bob can't read the reach-out notes about alice", kind: "read", as: "bob",
    sql: "select count(*) from public.coaching_followups where member_user_id = :alice", control: "select count(*) from public.coaching_followups where member_user_id = :alice", expect: "zero" },
  { id: "CO7", what: "carol (leader of another community) can't read them", kind: "read", as: "carol",
    sql: "select count(*) from public.coaching_followups where member_user_id = :alice", control: "select count(*) from public.coaching_followups where member_user_id = :alice", expect: "zero" },
  { id: "CO8", what: "dave can't write a reach-out note from a browser session", kind: "write", as: "dave",
    sql: "insert into public.coaching_followups (community_id, member_user_id, author_user_id, note) values (:commA, :alice, :dave, 'via browser')", expect: "refuse" },
  { id: "CO9", what: "dave can't read the digest send log from a browser session", kind: "read", as: "dave",
    sql: "select count(*) from public.coaching_digests where user_id = :dave", control: "select count(*) from public.coaching_digests where user_id = :dave", expect: "zero" },
  { id: "CO10", what: "a control: dave (her leader) can read alice's goals", kind: "read", as: "dave",
    sql: "select count(*) from public.quarterly_goals where user_id = :alice", control: "select count(*) from public.quarterly_goals where user_id = :alice", expect: "some" },
  // API keys for /api/mcp: server-only. No browser session can read a
  // key's hash or which communities it covers, or make one. DECISIONS.md
  // "MCP server for outside systems".
  { id: "AK1", what: "dave (leader) can't read the API keys", kind: "read", as: "dave",
    sql: "select count(*) from public.api_keys", control: "select count(*) from public.api_keys", expect: "zero" },
  { id: "AK2", what: "alice can't read the API keys", kind: "read", as: "alice",
    sql: "select count(*) from public.api_keys", control: "select count(*) from public.api_keys", expect: "zero" },
  { id: "AK3", what: "dave can't make an API key from a browser session", kind: "write", as: "dave",
    sql: "insert into public.api_keys (label, key_hash, key_hint, created_by) values ('via browser', 'zzprobe-browser', 'bmos_zz', :dave)", expect: "refuse" },
  // AI apps signing in over OAuth (DECISIONS.md "MCP sign-in with OAuth").
  // The token hook: approved apps and platform admins only, and their
  // token becomes mcp_assistant, which reaches nothing through the
  // database API. Ordinary sign-ins are untouched.
  { id: "OA1", what: "an admin (erin) signing in to an approved app gets the no-access role", kind: "read", as: "erin", role: "owner",
    sql: "select count(*) from (select public.mcp_access_token_hook(jsonb_build_object('user_id', :erin, 'claims', jsonb_build_object('sub', :erin, 'role', 'authenticated', 'client_id', :goodClient))) e) x where e->'claims'->>'role' = 'mcp_assistant'", control: "select 1", expect: "some" },
  { id: "OA2", what: "a member (alice) gets no token for an approved app", kind: "read", as: "alice", role: "owner",
    sql: "select count(*) from (select public.mcp_access_token_hook(jsonb_build_object('user_id', :alice, 'claims', jsonb_build_object('sub', :alice, 'role', 'authenticated', 'client_id', :goodClient))) e) x where e ? 'claims'", control: "select count(*) from (select public.mcp_access_token_hook(jsonb_build_object('user_id', :alice, 'claims', jsonb_build_object('sub', :alice, 'role', 'authenticated', 'client_id', :goodClient))) e) x where e ? 'error'", expect: "zero" },
  { id: "OA3", what: "an admin gets no token for an app that also returns somewhere unapproved", kind: "read", as: "erin", role: "owner",
    sql: "select count(*) from (select public.mcp_access_token_hook(jsonb_build_object('user_id', :erin, 'claims', jsonb_build_object('sub', :erin, 'role', 'authenticated', 'client_id', :badClient))) e) x where e ? 'claims'", control: "select count(*) from (select public.mcp_access_token_hook(jsonb_build_object('user_id', :erin, 'claims', jsonb_build_object('sub', :erin, 'role', 'authenticated', 'client_id', :badClient))) e) x where e ? 'error'", expect: "zero" },
  { id: "OA4", what: "an ordinary sign-in (no app) passes through unchanged", kind: "read", as: "alice", role: "owner",
    sql: "select count(*) from (select public.mcp_access_token_hook(jsonb_build_object('user_id', :alice, 'claims', jsonb_build_object('sub', :alice, 'role', 'authenticated'))) e) x where e->'claims'->>'role' = 'authenticated'", control: "select 1", expect: "some" },
  { id: "OA5", what: "an AI app's token can't read users", kind: "write", as: "erin", role: "mcp_assistant",
    sql: "select count(*) from public.users", expect: "refuse", detail: /permission denied/ },
  { id: "OA6", what: "an AI app's token can't read the partner survey", kind: "write", as: "erin", role: "mcp_assistant",
    sql: "select count(*) from public.partner_survey_responses", expect: "refuse", detail: /permission denied|does not exist/ },
  { id: "OA7", what: "an AI app's token can't read stored files", kind: "write", as: "erin", role: "mcp_assistant",
    sql: "select count(*) from storage.objects", expect: "refuse", detail: /permission denied/ },
  { id: "OA8", what: "the database API gate refuses an AI app's token before any function runs", kind: "write", as: "erin", role: "mcp_assistant",
    sql: "select public.mcp_request_gate()", expect: "refuse", detail: /only through its MCP server|permission denied for schema/ },
  { id: "OA9", what: "a signed-in member can't call the token hook", kind: "write", as: "alice",
    sql: "select public.mcp_access_token_hook(jsonb_build_object('user_id', :alice, 'claims', jsonb_build_object('sub', :alice, 'role', 'authenticated', 'client_id', :goodClient)))", expect: "refuse", detail: /permission denied/ },
  // Push notifications (DECISIONS.md "Installable app and push notifications").
  // A member sees and removes only his own devices; nobody else does, admins
  // included. Rows arrive only through save_push_subscription, which always
  // saves for the caller. Order matters: writes here stay for later probes.
  { id: "PS1", what: "alice can read her own push devices", kind: "read", as: "alice",
    sql: "select count(*) from public.push_subscriptions where user_id = :alice", control: "select count(*) from public.push_subscriptions where user_id = :alice", expect: "some" },
  { id: "PS2", what: "bob (same community) can't read alice's push devices", kind: "read", as: "bob",
    sql: "select count(*) from public.push_subscriptions where user_id = :alice", control: "select count(*) from public.push_subscriptions where user_id = :alice", expect: "zero" },
  { id: "PS3", what: "erin (platform admin) can't read alice's push devices", kind: "read", as: "erin",
    sql: "select count(*) from public.push_subscriptions where user_id = :alice", control: "select count(*) from public.push_subscriptions where user_id = :alice", expect: "zero" },
  { id: "PS4", what: "bob can't delete alice's push device", kind: "write", as: "bob",
    sql: "delete from public.push_subscriptions where user_id = :alice", expect: "refuse" },
  { id: "PS5", what: "alice can't insert a push device directly", kind: "write", as: "alice",
    sql: "insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (:alice, 'https://fcm.googleapis.com/fcm/send/zzprobe-direct', repeat('k', 30), repeat('a', 10))", expect: "refuse" },
  { id: "PS6", what: "alice can't hand her push device to bob", kind: "write", as: "alice",
    sql: "update public.push_subscriptions set user_id = :bob where user_id = :alice", expect: "refuse" },
  // Saving and checking who owns the row are separate probes: a statement
  // can't see rows inserted by a function it calls.
  { id: "PS7", what: "alice can save a device through the function", kind: "write", as: "alice",
    sql: "select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/zzprobe-new', repeat('k', 30), repeat('a', 10), 'Chrome on Mac')", expect: "allow" },
  { id: "PS8", what: "the device alice saved is hers", kind: "read", as: "alice",
    sql: "select count(*) from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/zzprobe-new' and user_id = :alice",
    control: "select count(*) from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/zzprobe-new' and user_id = :alice", expect: "some" },
  { id: "PS9", what: "bob can turn on a shared device alice had", kind: "write", as: "bob",
    sql: "select public.save_push_subscription('https://web.push.apple.com/zzprobe-shared', repeat('k', 30), repeat('a', 10), 'iPhone')", expect: "allow" },
  { id: "PS10", what: "the shared device is now bob's", kind: "read", as: "bob",
    sql: "select count(*) from public.push_subscriptions where endpoint = 'https://web.push.apple.com/zzprobe-shared' and user_id = :bob",
    control: "select count(*) from public.push_subscriptions where endpoint = 'https://web.push.apple.com/zzprobe-shared'", expect: "some" },
  { id: "PS11", what: "alice no longer sees the shared device", kind: "read", as: "alice",
    sql: "select count(*) from public.push_subscriptions where endpoint = 'https://web.push.apple.com/zzprobe-shared'",
    control: "select count(*) from public.push_subscriptions where endpoint = 'https://web.push.apple.com/zzprobe-shared'", expect: "zero" },
  { id: "PS12", what: "a signed-out caller can't save a device", kind: "write", as: "alice", role: "owner",
    // Earlier probes' claims are transaction-local and still set; clear them first.
    sql: "select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/zzprobe-anon', repeat('k', 30), repeat('a', 10)) from (select set_config('request.jwt.claims', '{}', true)) z", expect: "refuse", detail: /not signed in/ },
  { id: "PS13", what: "alice can delete her own push device", kind: "write", as: "alice",
    sql: "delete from public.push_subscriptions where user_id = :alice and endpoint = 'https://fcm.googleapis.com/fcm/send/zzprobe-alice'", expect: "allow" },
  { id: "PL1", what: "alice can't read the push send log, even her own rows", kind: "read", as: "alice",
    sql: "select count(*) from public.push_log where user_id = :alice", control: "select count(*) from public.push_log where user_id = :alice", expect: "zero" },
  { id: "PL2", what: "erin (platform admin) can read the push send log", kind: "read", as: "erin",
    sql: "select count(*) from public.push_log where user_id = :alice", control: "select count(*) from public.push_log where user_id = :alice", expect: "some" },
  { id: "PL3", what: "alice can't write the push send log", kind: "write", as: "alice",
    sql: "insert into public.push_log (user_id, kind, outcome) values (:alice, 'test', 'sent')", expect: "refuse" },
  { id: "PR1", what: "alice can't read the reminder send record, even her own rows", kind: "read", as: "alice",
    sql: "select count(*) from public.push_reminders_sent where user_id = :alice", control: "select count(*) from public.push_reminders_sent where user_id = :alice", expect: "zero" },
  { id: "PR2", what: "erin (platform admin) can't read the reminder send record either", kind: "read", as: "erin",
    sql: "select count(*) from public.push_reminders_sent where user_id = :alice", control: "select count(*) from public.push_reminders_sent where user_id = :alice", expect: "zero" },
  { id: "PR3", what: "alice can't mark a reminder as sent", kind: "write", as: "alice",
    sql: "insert into public.push_reminders_sent (user_id, sent_on) values (:alice, current_date + 1)", expect: "refuse" },
  { id: "PR4", what: "alice can't clear her reminder send record", kind: "write", as: "alice",
    sql: "delete from public.push_reminders_sent where user_id = :alice", expect: "refuse" },
  { id: "HC1", what: "alice can't read her community's hosting costs", kind: "read", as: "alice",
    sql: "select count(*) from public.community_hosting_costs where community_id = :commA", control: "select count(*) from public.community_hosting_costs where community_id = :commA", expect: "zero" },
  { id: "HC2", what: "carol (leader of B) can't read her own community's hosting costs", kind: "read", as: "carol",
    sql: "select count(*) from public.community_hosting_costs where community_id = :commB", control: "select count(*) from public.community_hosting_costs where community_id = :commB", expect: "zero" },
  { id: "HC3", what: "erin (platform admin) can't read hosting costs through the API either; the page uses the service role", kind: "read", as: "erin",
    sql: "select count(*) from public.community_hosting_costs where community_id = :commA", control: "select count(*) from public.community_hosting_costs where community_id = :commA", expect: "zero" },
  { id: "HC4", what: "alice can't write a hosting cost row", kind: "write", as: "alice",
    sql: "insert into public.community_hosting_costs (community_id, month, community_members, all_members) values (:commA, date_trunc('month', current_date - 400)::date, 1, 1)", expect: "refuse" },
  { id: "HC5", what: "erin can't read the database figure through the API", kind: "read", as: "erin",
    sql: "select count(*) from public.hosting_cost_settings", control: "select count(*) from public.hosting_cost_settings", expect: "zero" },
  { id: "HC6", what: "erin can't change the database figure through the API", kind: "write", as: "erin",
    sql: "update public.hosting_cost_settings set database_monthly_cents = 1 where id", expect: "refuse" },
];

// ---------------------------------------------------------------------------
// SQL generation
// ---------------------------------------------------------------------------

export type Ids = Record<"alice" | "bob" | "carol" | "dave" | "erin" | "goodClient" | "badClient" | "commA" | "commB" | "open" | "draft" | "onlyB" | "openLesson" | "draftLesson" | "onlyBLesson" | "openSection" | "draftSection" | "onlyBSection" | "chA", string>;

export function newIds(): Ids {
  const keys: (keyof Ids)[] = ["alice", "bob", "carol", "dave", "erin", "goodClient", "badClient", "commA", "commB", "open", "draft", "onlyB", "openLesson", "draftLesson", "onlyBLesson", "openSection", "draftSection", "onlyBSection", "chA"];
  return Object.fromEntries(keys.map((k) => [k, randomUUID()])) as Ids;
}

/** Replaces :name placeholders with uuid literals. */
export function bind(sql: string, ids: Ids): string {
  return sql.replace(/:([a-zA-Z]+)/g, (whole, name: string) =>
    name in ids ? `'${ids[name as keyof Ids]}'::uuid` : whole,
  );
}

const q = (s: string) => `$q$${s}$q$`;

function fixturesSql(ids: Ids): string {
  const users = (["alice", "bob", "carol", "dave", "erin"] as const)
    .map((u) => `('${ids[u]}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-probe-${u}-${ids[u].slice(0, 8)}@braveman.test', now(), now())`)
    .join(",\n    ");
  return `
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
    ${users};
  update public.users set subscription_status = 'comped', onboarding_step = ${ONBOARDING_STEPS_TOTAL} where id in ('${ids.alice}', '${ids.bob}', '${ids.carol}', '${ids.dave}', '${ids.erin}');
  -- erin: a platform admin with no membership in the probe communities.
  update public.users set is_platform_admin = true where id = '${ids.erin}';
  insert into public.communities (id, name, slug) values
    ('${ids.commA}', '[IT-TEST] probe A', 'zz-probe-a-${ids.commA.slice(0, 8)}'),
    ('${ids.commB}', '[IT-TEST] probe B', 'zz-probe-b-${ids.commB.slice(0, 8)}');
  -- Platform admins are auto-added to every new community; the probes
  -- need communities holding only the fixture members.
  delete from public.memberships where community_id in ('${ids.commA}', '${ids.commB}');
  insert into public.memberships (user_id, community_id, role, status) values
    ('${ids.alice}', '${ids.commA}', 'member', 'active'),
    ('${ids.bob}', '${ids.commA}', 'member', 'active'),
    ('${ids.carol}', '${ids.commB}', 'leader', 'active'),
    ('${ids.dave}', '${ids.commA}', 'leader', 'active');
  insert into public.missions (user_id, community_id, description, pillar_code, target_date, target_dates, created_by)
    values ('${ids.alice}', '${ids.commA}', 'Call her at lunch Tuesday', 'B', ${NEXT_MON} + 1, array[${NEXT_MON} + 1], 'user');
  -- Locked-week fixtures: A locks a week 8 days after it ends, so last
  -- week is open every day and the week before is always locked.
  update public.communities set week_lock_days = 8 where id = '${ids.commA}';
  insert into public.missions (user_id, community_id, description, pillar_code, target_date, target_dates, created_by)
    values ('${ids.alice}', '${ids.commA}', 'Take the boys fishing Tuesday', 'R', ${LOCKED_MON} + 1, array[${LOCKED_MON} + 1], 'user'),
           ('${ids.alice}', '${ids.commA}', 'Lift four times this week', 'V', ${LAST_MON} + 2, array[${LAST_MON} + 2], 'user');
  insert into public.daily_checkins (user_id, date, pillar_code, value) values ('${ids.alice}', current_date, 'B', 1);
  insert into public.daily_reflections (user_id, date, wins) values ('${ids.alice}', current_date, 'Showed up');
  insert into public.partner_profiles (user_id, partner_name) values ('${ids.alice}', 'Sam');
  insert into public.quarterly_goals (user_id, quarter_start, focus_area, desired_end_state, status, source) values
    ('${ids.alice}', date_trunc('quarter', current_date)::date, 'V', 'Deadlift 315', 'active', 'user'),
    ('${ids.alice}', date_trunc('quarter', current_date)::date, 'A', 'Close three clients', 'active', 'user');
  insert into public.courses (id, title, slug, is_published, uses_sections) values
    ('${ids.open}', 'zz probe open', 'zz-probe-open-${ids.open.slice(0, 8)}', true, true),
    ('${ids.draft}', 'zz probe draft', 'zz-probe-draft-${ids.draft.slice(0, 8)}', false, true),
    ('${ids.onlyB}', 'zz probe only B', 'zz-probe-onlyb-${ids.onlyB.slice(0, 8)}', true, true);
  insert into public.course_sections (id, course_id, title, sort_order) values
    ('${ids.openSection}', '${ids.open}', 'Intro', 0),
    ('${ids.draftSection}', '${ids.draft}', 'Intro', 0),
    ('${ids.onlyBSection}', '${ids.onlyB}', 'Intro', 0);
  insert into public.course_communities (course_id, community_id) values ('${ids.onlyB}', '${ids.commB}');
  insert into public.lessons (id, course_id, section_id, title, sort_order) values
    ('${ids.openLesson}', '${ids.open}', '${ids.openSection}', 'L1', 0),
    ('${ids.draftLesson}', '${ids.draft}', '${ids.draftSection}', 'L1', 0),
    ('${ids.onlyBLesson}', '${ids.onlyB}', '${ids.onlyBSection}', 'L1', 0);
  insert into storage.objects (bucket_id, name) values ('lesson-files', 'zz-probe/fixture.pdf');
  insert into public.membership_billing (membership_id, user_id, community_id, stripe_customer_id, stripe_subscription_id, status, payment_failed_at)
    select id, user_id, community_id, 'cus_zzprobe', 'sub_zzprobe_${ids.alice.slice(0, 8)}', 'past_due', now()
    from public.memberships where user_id = '${ids.alice}' and community_id = '${ids.commA}';
  insert into public.stripe_events (id, type) values ('evt_zzprobe_${ids.alice.slice(0, 8)}', 'invoice.payment_failed');
  -- Only once the challenges migration exists (it can arrive via --pending).
  if to_regclass('public.challenges') is not null then
    execute $c$insert into public.challenges (id, community_id, name, pillar_code, mission_description, days, target, starts_on, ends_on)
      values ('${ids.chA}', '${ids.commA}', 'zz probe challenge', 'V', 'Walk 10 km before work', array[1,3,5]::smallint[], 2, current_date - 21, current_date + 60)$c$;
    execute $c$insert into public.challenge_participants (challenge_id, user_id, status, joined_at) values ('${ids.chA}', '${ids.bob}', 'in', now())$c$;
    -- bob's challenge missions for last week and the week before, Mon/Wed/Fri.
    -- He ticked Monday of the week before, which community A has since locked.
    execute $c$insert into public.missions (user_id, community_id, description, pillar_code, target_date, target_dates, created_by, challenge_id)
      select '${ids.bob}', '${ids.commA}', 'Walk 10 km before work', 'V', w + 4, array[w, w + 2, w + 4], 'user', '${ids.chA}'
      from (values (${LAST_MON}), (${LOCKED_MON})) as x(w)$c$;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'missions' and column_name = 'done_dates') then
      execute $c$update public.missions set done_dates = array[${LOCKED_MON}] where user_id = '${ids.bob}' and target_date = ${LOCKED_MON} + 4$c$;
    end if;
    execute $c$insert into public.weeks (community_id, start_date, locked_at) values ('${ids.commA}', ${LOCKED_MON}, now())$c$;
  end if;
  -- Push devices: two for alice (one she keeps, one a shared computer bob
  -- signs in on later), and a log row (once the push migration exists).
  if to_regclass('public.push_subscriptions') is not null then
    execute $c$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, device_label) values
      ('${ids.alice}', 'https://fcm.googleapis.com/fcm/send/zzprobe-alice', repeat('k', 30), repeat('a', 10), 'Chrome on Mac'),
      ('${ids.alice}', 'https://web.push.apple.com/zzprobe-shared', repeat('k', 30), repeat('a', 10), 'iPhone')$c$;
    execute $c$insert into public.push_log (user_id, kind, outcome, status_code) values ('${ids.alice}', 'test', 'sent', 201)$c$;
  end if;
  -- A morning reminder already sent to alice today (once that migration exists).
  if to_regclass('public.push_reminders_sent') is not null then
    execute $c$insert into public.push_reminders_sent (user_id, sent_on) values ('${ids.alice}', current_date)$c$;
  end if;
  -- A hosting cost row for alice's community (once that migration exists).
  if to_regclass('public.community_hosting_costs') is not null then
    execute $c$insert into public.community_hosting_costs (community_id, month, token_cents, community_members, all_members) values
      ('${ids.commA}', date_trunc('month', current_date)::date, 123, 3, 9),
      ('${ids.commB}', date_trunc('month', current_date)::date, 456, 2, 9)$c$;
  end if;
  -- Coaching rows about alice (once the coaching migration exists).
  if to_regclass('public.mission_goal_fit') is not null then
    execute $c$insert into public.missions (user_id, community_id, description, pillar_code, target_date, target_dates, created_by, quarterly_goal_id)
      select '${ids.alice}', '${ids.commA}', 'Deadlift 5x5 at 255 Tuesday', 'V', ${NEXT_MON} + 1, array[${NEXT_MON} + 1], 'user', id
      from public.quarterly_goals where user_id = '${ids.alice}' and focus_area = 'V' limit 1$c$;
    execute $c$insert into public.mission_goal_fit (mission_id, goal_id, verdict, input_hash, model)
      select id, quarterly_goal_id, 'no_link', 'zzprobe', 'zz-probe' from public.missions where user_id = '${ids.alice}' and quarterly_goal_id is not null$c$;
    execute $c$insert into public.coaching_followups (community_id, member_user_id, author_user_id, note) values ('${ids.commA}', '${ids.alice}', '${ids.dave}', 'Talked Tuesday')$c$;
    execute $c$insert into public.coaching_digests (user_id, week_start) values ('${ids.dave}', current_date)$c$;
  end if;
  -- Two OAuth clients (once the MCP sign-in migration exists): one that
  -- returns only to Grok, one that also returns somewhere else.
  if to_regprocedure('public.mcp_access_token_hook(jsonb)') is not null then
    execute $c$insert into auth.oauth_clients (id, registration_type, redirect_uris, grant_types, client_name, client_type, token_endpoint_auth_method, created_at, updated_at)
      values ('${ids.goodClient}', 'dynamic', 'https://grok.com/connectors-oauth-exchange-code/', 'authorization_code,refresh_token', 'zz probe Grok', 'public', 'none', now(), now()),
             ('${ids.badClient}', 'dynamic', 'https://grok.com/connectors-oauth-exchange-code/,https://evil.example/cb', 'authorization_code,refresh_token', 'zz probe Grok', 'public', 'none', now(), now())$c$;
  end if;
  -- An API key covering community A (once the api_keys migration exists).
  if to_regclass('public.api_keys') is not null then
    execute $c$insert into public.api_keys (label, key_hash, key_hint, community_ids, created_by) values ('zz probe', 'zzprobe-hash', 'bmos_zz', array['${ids.commA}']::uuid[], '${ids.dave}')$c$;
  end if;

  -- Self-check scratch tables: one deliberately wrong policy, one right.
  create table public.zz_probe_leaky (owner uuid not null, secret text);
  create table public.zz_probe_tight (owner uuid not null, secret text);
  alter table public.zz_probe_leaky enable row level security;
  alter table public.zz_probe_tight enable row level security;
  create policy "wrong on purpose" on public.zz_probe_leaky for select to authenticated using (true);
  create policy "owner only" on public.zz_probe_tight for select to authenticated using (owner = auth.uid());
  grant select on public.zz_probe_leaky, public.zz_probe_tight to authenticated;
  insert into public.zz_probe_leaky values ('${ids.alice}', 'alice only');
  insert into public.zz_probe_tight values ('${ids.alice}', 'alice only');`;
}

function asUser(uid: string, role: ProbeRole = "authenticated"): string {
  if (role === "owner") return "";
  return `perform set_config('request.jwt.claims', json_build_object('sub', '${uid}', 'role', '${role}')::text, true);
    set local role ${role};`;
}

function probeSql(p: Probe, ids: Ids): string {
  const uid = ids[p.as];
  const role = p.role ?? "authenticated";
  if (p.kind === "read") {
    return `
  -- ${p.id}: ${p.what}
  execute ${q(bind(p.control, ids))} into c;
  begin
    ${asUser(uid, role)}
    execute ${q(bind(p.sql, ids))} into n;
    reset role;
    res := res || jsonb_build_array(jsonb_build_object('id', '${p.id}', 'outcome', 'count', 'n', n, 'control', c));
  exception when others then
    reset role;
    get stacked diagnostics m = message_text, d = pg_exception_detail;
    res := res || jsonb_build_array(jsonb_build_object('id', '${p.id}', 'outcome', 'error', 'err', m, 'detail', d, 'control', c));
  end;`;
  }
  return `
  -- ${p.id}: ${p.what}
  begin
    ${asUser(uid, role)}
    execute ${q(bind(p.sql, ids))};
    get diagnostics n = row_count;
    reset role;
    res := res || jsonb_build_array(jsonb_build_object('id', '${p.id}', 'outcome', 'ok', 'rows', n));
  exception when others then
    reset role;
    get stacked diagnostics m = message_text, d = pg_exception_detail;
    res := res || jsonb_build_array(jsonb_build_object('id', '${p.id}', 'outcome', 'error', 'err', m, 'detail', d));
  end;`;
}

/**
 * Which results one run reports. Supabase CLI 3.x cuts a database error
 * message off at about 1,000 characters, and the results travel in the
 * error that aborts the transaction, so a run reports only a slice
 * (1-based, inclusive). Every run still executes every probe in order, so
 * a probe sees the same state whichever slice reports it.
 */
export type Slice = { from: number; to: number };

export function buildSql(probes: Probe[], ids: Ids, pendingSql?: string, slice?: Slice): string {
  // Probes that check the refusal's wording get the full text; the rest get
  // a short excerpt, which is all their report line shows.
  const keepFull = probes.filter((p) => p.kind === "write" && p.detail).map((p) => `'${p.id}'`);
  const full = keepFull.length ? `e->>'id' in (${keepFull.join(", ")})` : "false";
  const report = slice
    ? `(select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', e->>'id', 'outcome', e->>'outcome', 'n', e->'n', 'control', e->'control', 'rows', e->'rows',
         'err', case when ${full} then e->>'err' else left(e->>'err', 90) end,
         'detail', case when ${full} then e->>'detail' else left(e->>'detail', 60) end)) order by i), '[]'::jsonb)
       from jsonb_array_elements(res) with ordinality t(e, i) where i between ${slice.from} and ${slice.to})`
    : "res";
  return `begin;
${pendingSql ? `-- pending migration, applied inside the rolled-back transaction\n${pendingSql}\n` : ""}
do $probe$
declare
  res jsonb := '[]'::jsonb;
  n bigint;
  c bigint;
  m text;
  d text;
begin
${fixturesSql(ids)}
${probes.map((p) => probeSql(p, ids)).join("\n")}

  -- Report by raising: the error aborts the transaction, so nothing above
  -- survives, whatever happened.
  raise exception 'PROBE_RESULTS:%', replace(encode(convert_to(${report}::text, 'utf8'), 'base64'), E'\\n', '');
end
$probe$;
rollback;
`;
}

// ---------------------------------------------------------------------------
// Judging
// ---------------------------------------------------------------------------

export type Verdict = { probe: Probe; pass: boolean; observed: string };

export function judge(p: Probe, o: Observation | undefined): Verdict {
  if (!o) return { probe: p, pass: false, observed: "no result (the run stopped before this probe)" };
  if (p.kind === "read") {
    if (o.outcome === "error") return { probe: p, pass: false, observed: `error: ${o.err}` };
    const n = o.n ?? 0;
    const control = o.control ?? 0;
    if (p.expect === "zero") {
      // A zero only counts beside a control that found rows.
      if (control === 0) return { probe: p, pass: false, observed: `0 of 0: the control found no rows, so this zero proves nothing` };
      return { probe: p, pass: n === 0, observed: `${n} of ${control}` };
    }
    return { probe: p, pass: n > 0, observed: `${n} of ${control}` };
  }
  if (p.expect === "allow") {
    if (o.outcome === "error") return { probe: p, pass: false, observed: `refused: ${o.err}` };
    return { probe: p, pass: (o.rows ?? 0) > 0, observed: `${o.rows} row(s) written` };
  }
  // refuse: an error, or an UPDATE/DELETE that RLS filtered to zero rows
  if (o.outcome === "ok") {
    return { probe: p, pass: (o.rows ?? 0) === 0, observed: `${o.rows} row(s) written` };
  }
  const text = `${o.err ?? ""} ${o.detail ?? ""}`;
  if (p.detail && !p.detail.test(text)) {
    return { probe: p, pass: false, observed: `refused, but not by the expected rule: ${o.err}` };
  }
  return { probe: p, pass: true, observed: `refused: ${o.err}` };
}

export function parseResults(message: string): Observation[] | null {
  const m = message.match(/PROBE_RESULTS:([A-Za-z0-9+/=]+)/);
  if (!m) return null;
  return JSON.parse(Buffer.from(m[1], "base64").toString("utf8")) as Observation[];
}

/** True when a migration would end the probe transaction itself. Ignores
 *  dollar-quoted bodies and comments, so a function's closing `end;` isn't
 *  mistaken for a commit (docs/failure-modes.md FM-12). */
export function commitsOwnTransaction(sql: string): boolean {
  const outside = sql
    .replace(/(\$[A-Za-z_]*\$)[\s\S]*?\1/g, "")
    .replace(/--[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  return /^\s*(commit|end)\s*;/im.test(outside);
}

// ---------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------

function main(): void {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const pi = args.indexOf("--pending");
  const pendingPath = pi >= 0 ? args[pi + 1] : undefined;

  const ref = assertLinkedDev();
  const pendingSql = pendingPath ? readFileSync(pendingPath, "utf8") : undefined;
  if (pendingSql && commitsOwnTransaction(pendingSql)) {
    console.error(`[rls:hazards] ${pendingPath} commits its own transaction; refusing, since that would make it permanent.`);
    process.exit(2);
  }

  // One run per slice of results (see Slice); each run is its own
  // rolled-back transaction with fresh fixtures.
  const observations: Observation[] = [];
  let runs = 0;
  let size = 4; // ~1,000 characters fit about four results after base64
  for (let from = 1; from <= PROBES.length; ) {
    const slice = { from, to: Math.min(from + size - 1, PROBES.length) };
    const res = runLinkedSql(buildSql(PROBES, newIds(), pendingSql, slice));
    runs += 1;
    let got: Observation[] | null = null;
    try {
      got = res.ok ? null : parseResults(res.message);
    } catch {
      got = null; // cut off by the CLI: report fewer per run
    }
    const complete = got !== null && got.length === slice.to - slice.from + 1;
    if (!complete) {
      if (size > 1 && !res.ok && /PROBE_RESULTS:/.test(res.message)) {
        size = Math.max(1, Math.floor(size / 2));
        continue;
      }
      console.error(`[rls:hazards] the probe run didn't report results for probes ${slice.from}-${slice.to}. Database said:\n${res.ok ? "(no error, which means the transaction didn't abort; check the SQL)" : res.message}`);
      process.exit(1);
    }
    observations.push(...got!);
    from = slice.to + 1;
  }

  const verdicts = PROBES.map((p) => judge(p, observations.find((o) => o.id === p.id)));
  const passed = verdicts.filter((v) => v.pass);
  const failed = verdicts.filter((v) => !v.pass);
  const selfCheck = verdicts.find((v) => v.probe.id === "CTRL-leak");

  if (asJson) {
    console.log(JSON.stringify({ project: ref, pending: pendingPath ?? null, verdicts: verdicts.map((v) => ({ id: v.probe.id, pass: v.pass, observed: v.observed })) }, null, 2));
  } else {
    console.log(`[rls:hazards] project ${ref}${pendingPath ? `, with pending ${pendingPath}` : ""}. Results come from ${runs} runs of all ${PROBES.length} probes, each in its own transaction that was rolled back, each reporting a slice.\n`);
    for (const v of verdicts) {
      console.log(`${v.pass ? "PASS" : "FAIL"}  ${v.probe.id.padEnd(10)} ${v.probe.what}\n      ${v.observed}`);
    }
    console.log(`\nProbes: ${passed.length} pass, ${failed.length} fail${failed.length ? ` (first red: ${failed[0].probe.id})` : ""}`);
    if (selfCheck && !selfCheck.pass) {
      console.log("SELF-CHECK FAILED: the planted wrong policy didn't leak, so the probes can't see leaks. Don't trust any result above.");
    }
  }
  if (failed.length > 0) process.exit(1);
}

if (isEntryPoint(import.meta.url)) {
  main();
}
