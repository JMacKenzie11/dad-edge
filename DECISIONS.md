# DECISIONS

Live log. When the spec is silent, choices land here.

## Section 11 open items (resolved by user in build kickoff)

1. **Leaderboard composite** — 70% Daily Living weekly total (normalized to /56), 30% mission completion rate. Formula: `round( (dailyTotal/56)*100*0.7 + missionRate*100*0.3 )`.
2. **Late-completed missions** — full credit, `completed_late` flag set true; UI renders "Completed · late" pill.
3. **Missions cap** — 5 per week per user. Enforced by DB trigger `enforce_mission_weekly_cap_trg` and app validation.
4. **Win-back window** — 30 days after `deactivated_at`. Encoded in `src/lib/entitlement.ts` (`WIN_BACK_DAYS`) and memberships.`canceled_visible_until`.
5. **Price point** — $39/month; **coach message allowance** — 150 messages/month. Recorded here for Phase 2 metering; no runtime impact yet.
6. **Coach conversation flags** — platform admin only. RLS policy on `coach_flags_queue` scoped to `is_platform_admin()`; community leaders have no read access.

## Smallest-reasonable-choice log (build-time defaults)

- **Branding folder path.** Spec references `/branding`; actual repo folder is `Dad Edge Branding Guidelines/`. Web-optimized assets live at `/public/brand/` and are the runtime source; the raw folder remains untouched as archival. `/public/brand` is the only path components reference.
- **Tracker filename.** Spec references `DAD_EDGE_BRAVEMAN_TRACKING_2026-2.xlsx`; actual file is `Brave Man Sheet.xlsx`. Importer accepts either via `--file` arg; defaults to `Brave Man Sheet.xlsx` if the spec-named file is absent.
- **Migration application.** Migrations authored as `supabase/migrations/*.sql`. Apply locally via `npx supabase start && npx supabase db reset` (Docker required) or push to a hosted project via `npx supabase link && npx supabase db push`. See README §Migrations.
- **Fonts.** Trade Gothic Bold and Proxima Nova are licensed via Adobe Fonts; not shipped yet. Fallbacks (Archivo, Inter) load via `next/font/google` in `src/lib/fonts.ts`. Swapping to Adobe Fonts requires only replacing that file — no component edits.
- **Tailwind version.** Tailwind v4 alpha (uses `@theme` in `globals.css`) so the token file is the single source of truth and Tailwind classes plus `var(--color-*)` refer to the same values.
- **Route group scaffolding.** `(app)`, `(leader)`, `(admin)` groups created empty for Checkpoint A; populated in Checkpoint B onward.
- **User timezone default.** `America/Chicago` at DB level; overridden per-user in onboarding. Chosen because Dad Edge HQ operates in CST.
- **Pillar color mapping.** Rotated blue/cyan/green/orange/purple/red across B/R/A/V/E/M and tints of blue/cyan for A2/N so eight distinct hues stay within the approved palette. Locked in `src/lib/pillars.ts` and CSS tokens.
- **Streak visual.** Triangle glyph (▲) as a stand-in for a flame icon so no additional asset is needed and the mark stays visually consistent with the "command center" language. Replaceable with an inline SVG later without contract change.
- **Design route protection.** Public in dev; requires `ALLOW_DESIGN_ROUTE=1` in production. Prevents leaking the component library on live tenants.
- **`users.canceled_at`.** Added via migration `20260713000008` so the §5 entitlement gate has a per-user "when did canceled state begin" moment; `memberships.deactivated_at` is per-community and doesn't fit the app-level gate.
- **Check-in three-state cycle.** Toggle rotates null → 1 → 0 → null. Blank-vs-zero preserved (null deletes the row via the server action; 0 upserts a value=0 row).
- **Mission concreteness gate implementation.** Rejects vague-only patterns ("be more present", "focus on…", "improve"), requires an action verb in the first three words, requires target_date to be a real ISO date, and enforces min-length 8 (DB backstop mirrors this). Full list in `src/lib/validation/mission.ts`.
- **Weekly mission cap enforced twice.** Server-action validation counts the same week the DB trigger counts, so the UI can show "Weekly cap reached" without waiting for the DB error.
- **Streak flavor.** Engagement streak (consecutive prior days with any check-in row) is what the header chip on /today shows. Per-pillar streaks come with the community view (Checkpoint C).
- **Session helper redirect strategy.** `requireUser` redirects to `/login?next=…`; `requireAccess` redirects to `/inactive` when the gate returns none. Read-only (canceled-within-win-back) still renders pages, but write-path server actions early-return `Read-only account.`.
- **Seed script writes as service role.** Uses `auth.admin.createUser` so seeded members can sign in via magic link with the same email. Idempotent via natural keys (`user + date + pillar`, `slug`, `user + community`).
- **Onboarding tracked as `users.onboarding_step` (0..7).** Migration `20260713000009` adds it. `requireAccess()` redirects to the resume step; onboarding layout redirects home when complete. Backfill treats anyone with a check-in row as fully onboarded.
- **`users.why_yes` column.** Same migration adds it so the coach can read the man's stated reason on first conversation (Phase 2). Never surfaced in community views.
- **Onboarding partner+kids steps are skippable.** Per §12.1: identity and why are required, partner/kids optional. Skip advances the step counter so the user isn't looped back.
- **Missions in leaderboard denominator.** `mission_rate = completed / (completed + missed)` — planned-but-not-yet-past does not penalize. Rolled-over is neutral. Matches DECISION #1 intent (rate captures follow-through, not ambition).
- **Streaks tab replaces composite with streak days.** Composite drives Weekly/Monthly rows; the Streaks tab ranks purely by engagement streak, using the leaderboard row layout with `composite` field holding the streak number for display.
- **Community scorecard shows within-win-back inactive members.** Per §5: canceled members still visible to their group for the 30-day window. Row gets an "INACTIVE" badge; no leaderboard placement (`.eq("status", "active")` on leaderboard queries).
- **Survey notes are required-in-UI.** The DB allows null `note` for flexibility, but the take-survey form refuses to submit unless every question has a note. Her words are the point; scores without notes are worthless.
- **Family-layer joins use array-safe casting.** Supabase-JS types Foreign Key joins as arrays regardless of `.maybeSingle()` semantics on the parent, so accessors do `Array.isArray(x) ? x[0] : x` to handle both shapes. Documented once here; pattern is consistent across `/community`, `/me`, `/community/leaderboard`.

## ITC Addendum

Ad-hoc ITC Map Builder for the Boardroom group. Intentionally isolated from the main app; deeper integration comes later. Isolation guarantees are documented in `docs/itc-isolation.md`.

- **Ad-hoc auth is a hard boundary.** ITC uses its own email+password (fixed `1111`) login, a separate `itc_participants` table, and a distinct HMAC-signed cookie (`itc_session`, path=`/itc`). The main `users` table and Supabase auth are never touched by the ITC flow. Matching emails do not link the two identities.
- **Cookie scoping.** `itc_session` is set with `path=/itc`, so browsers do not send it to any other route. Main middleware also short-circuits on `/itc/*` and never runs Supabase session refresh for those requests.
- **RLS deny-all on `itc_*` tables.** All ITC tables have RLS enabled with zero policies. The anon key cannot see them at all. Only the service role (via `/api/itc/*` server code) reads or writes. Participant scoping happens at the API layer, keyed off the `itc_session` cookie's `pid`.
- **Model selection.** `ITC_COACH_MODEL` defaults to `claude-sonnet-5`. Configurable via env so the model can be swapped without a deploy. User confirmed the model ID on 2026-08-11; if the API rejects it at runtime, override the env var.
- **Vercel Hobby-tier cron.** Removed the hourly cron entry from `vercel.json` (the endpoint stays for manual/future use). Hobby accounts only allow daily schedules.
- **Feature flag `ITC_DEMO_AUTH`.** When unset or not `"1"`, the entire `/itc/*` tree 404s via the ITC layout gate. This is how the feature is disabled in production without removing code.
- **`itc_worries.behavior_id UNIQUE NOT NULL`.** Schema enforces exactly one worry per behavior. API stage-machine also refuses to transition to `commitments` until every behavior has a worry.
- **`pillar_code` enum reuse.** ITC maps carry a BRAVEMAN pillar so the ad-hoc feature stays aligned with the main framework vocabulary. No new pillar taxonomy.

## ITC v2 Elevation

Multi-checkpoint upgrade. Judgment calls per checkpoint.

### Checkpoint A — infrastructure

- **Retry cadence.** `runItcCoachTurn` now attempts `generateObject` three times total (initial + 2 retries) before falling back to `generateText`. Chose 3 not 2 because the observed "no object generated" errors were transient in the reviewed session; two retries got us into cost/latency territory (each attempt is a full turn). If cost/latency hurts, drop to 2.
- **Text fallback returns action:null.** A prose-only reply cannot advance stages or save entries — the stage machine and rubric checks (Checkpoint C onward) rely on structured actions. Losing an action for one turn is preferable to a bogus one. The affirmation safety net in `sendCoachMessage` still fires, so goal-lock isn't blocked by a fallback.
- **Empty-turn / dedupe policy.** Guard runs after every coach turn (including the fallback path). Empty replies get one nudge-and-regen. Consecutive verbatim duplicates get one nudge-and-regen with an inline system-message hint. A second failure is accepted — the fallback path guarantees a non-empty string, so nothing empty ever hits the DB.
- **Formatting default is at the prompt.** Numbered-list-for-more-than-two-items and re-display-relevant-list-when-asking are now mandatory in the system prompt, not a UI post-process. Post-processing prose into lists would be brittle; instructing the model is cheaper and cleaner.
- **Live map panel scope for A.** Verified goal, behaviors, worries render live as they lock (columns 1–3). Hidden commitments (col 4) and Big Assumptions (col 5) still render as placeholders because no capture flow exists yet — those wire up in Checkpoint D. Review-stage rendering piggybacks on the always-on right-side panel; no chat recap needed on desktop, and the numbered-list default (1.2) covers mobile and any admin-only chat surface.
- **`/admin/itc` vs `/itc/admin` naming.** Instruction referenced `/admin/itc`; shipped route is `/itc/admin`. Kept the current route since it's already in production and admin nav links point at it. Rename can happen later without functional change.

### Checkpoint B — Column 2 pruning + 1:1 worry gate

- **Parked, not deleted.** Behaviors below the cap set `selected=false` rather than being removed. Guides emphasize the fuller picture is useful context even if only a subset gets a worry pairing. Kept a separate delete affordance for actual typos.
- **Single `prune_behaviors` action instead of batched park/unpark.** Coach emits one `keep_indices` array; server sets `selected=true` for those and `selected=false` for everything else. Atomic, single-turn, and lets the coach propose a whole reshaped set in one move. Alternative (individual park/unpark actions) would require multi-turn coach flow which the current one-action-per-turn schema doesn't support.
- **1-based indices in the schema.** The coach emits 1-based `keep_indices` matching the numbered list it sees in the context block. UUIDs would be reliable but hard for the model to output correctly; index-into-order is simpler and matches how the coach references the list conversationally.
- **Gates enforced in `advanceStage`, not in the client.** `behaviors → worries` refuses if selected count is <1 or >5; `worries → commitments` refuses if any selected behavior lacks a worry. Client-side "continue" button gates on the same rule, but the server is authoritative.
- **`itc_worries.behavior_id UNIQUE` already exists** (per the original addendum). Now paired with the server-side 1:1 gate — the DB constraint prevents two worries per behavior, the stage gate prevents advancement with any missing worry. Both fire.
- **No affirmation safety net at behaviors stage.** The manual "I'm done adding behaviors — continue" button is always available and the coach's prompt is explicit about emitting advance_stage on affirmation. The goal-stage affirmation net was needed because the coach was mid-turn between propose_goal and advance_stage; behaviors doesn't have that seam.

### Checkpoint C — worry depth (rubric + excavation + no false praise)

- **Rubric model = Haiku.** `ITC_RUBRIC_MODEL` defaults to `claude-haiku-4-5-20251001`. Sonnet is overkill for three binary judgments; Haiku is fast, cheap, and firm. Chose an env override so the rubric can be swapped without a deploy.
- **Three binary criteria, sum to 0–3.** is_fear, is_first_person_felt, touches_self_image. Score < 2 always rejects. Score 2 requires at least one prior attempt (i.e., at least one excavation pass). Score 3 locks immediately. Simpler than a continuous score and easier to explain to the coach in prompt.
- **`itc_worry_attempts` table.** Every `propose_worry` lands here with its rubric score and accept/reject state, so the excavation-pass count for a behavior is a cheap `count(*)` rather than transcript heuristics. Enables the "score 2 needs a second attempt" rule without special history walks.
- **Rejections surface to the coach as `[action rejected]` system messages.** Existing catch already writes those. The coach input now includes the last 3 for the next turn's context block. Alternatively I could inject as assistant turns — chose not to because they'd render in the coachee's chat panel.
- **No worry capture UI panel.** Worries are captured exclusively via the coach's `propose_worry` action. The reviewed session showed the coach happily accepting shallow worries when the man typed them freely; forcing every worry through the rubric via a coach turn keeps depth honest. If the coach breaks down completely and can't drive it, the fallback is: participant asks the coach to try again.
- **No-false-praise ban is duplicated in the prompt, not only in the voice-and-tone doc.** The reviewed session showed the model drifted into "brave," "raw," "things most guys never say out loud" praise at exactly the moment the rubric would have scored 1/3. Explicit list of banned praise phrases at the worry-stage instructions.
- **behavior_index vs. behavior_id in propose_worry.** Same reasoning as prune_behaviors: 1-based indices into a stable ordered list are easier for the model to output correctly than UUIDs. The context block shows the selected-behavior numbering explicitly.
- **Server error message is a coach instruction, not user-facing.** "worry not deep enough (score X/3)... Keep excavating with the coachee — do NOT re-propose the same text." The message is captured as a `[action rejected]` system message and only surfaced to the coach's next turn context. The coachee never sees the rubric score.

### Checkpoint D — columns 3–4, reveal, prioritization, test design

- **Two rubrics beyond the worry one.** Commitments rubric is binary-pass (self-protective + first-person, no productivity-blog phrasing); assumptions rubric is the same 3-criterion shape as worries (finished-then + first-person felt + lands in identity/Big Time Bad). Chose consistency with the worry pattern where possible; commitments got a pass/fail because "self-protective" is really the whole test.
- **Reveal beat and full walkthrough are separate.** `reveal_delivered` here tracks the brief gas-and-brake beat at the end of column 3 (v2 3.3b). The deeper immune-system walkthrough gets its own stage and its own `walkthrough_delivered` flag in the next commit. Keeping the two distinct so we can gate prioritize on the walkthrough while still letting the reveal happen mid-column.
- **`itc_assumption_commitments` join table.** Assumptions consolidate — one Big Assumption underwrites several commitments. Join table records which commitments an assumption covers; the map panel renders the coverage inline. Alternative (array column on itc_assumptions) would break relational hygiene and make coverage checks slower.
- **Coverage gate at `assumptions → review`.** Every commitment must be covered by at least one assumption link. Prevents advancing with orphaned commitments and forces the coach to consolidate honestly.
- **Prioritization uses recommend_ then select_ actions.** Coach recommends first (per v2 3.5 — inverted in the reviewed session), then the coachee's pick wins. Two actions so both signals persist and the map panel can render both "coach recommends" and "selected for testing" states clearly.
- **Test design action wiring deferred to Checkpoint E.** The four Appendix D fields and target_date already exist in `itc_tests`. Wiring a `propose_test` action + the target-date validation is straightforward but adds another set of moving parts. Prompt instructs the coach to walk the coachee through the four fields in prose meanwhile; migration path is a one-commit follow-up if E surfaces a real UX need.
- **Rubric feedback surfaces to coach the same way as worries.** Rejected `propose_commitment` and `propose_assumption` both throw with an instruction to rework rather than re-propose. `[action rejected]` messages accumulate in the coach's context via the same last-3 feed established in C.

## Immune System Walkthrough

- **New stage `immune_system` slotted between `review` and `prioritize`.** Distinct from the brief 3.3b reveal beat at column 3 (which stays as-is). Prioritize is now gated on `walkthrough_delivered`, not `reveal_delivered`. Two flags, two beats, no ambiguity.
- **Text-only three-movement delivery for the MVP.** The spec calls for a lit-up in-action visual mode on the map panel (assumption → commitment → behavior → goal, sequential highlight, replay control). Ships in this commit as text only via the prompt's three-movement narrative. Visual choreography deferred as a follow-up; when it ships it can piggyback on the assumption-commitment join table already in place. Fallback rule the spec mandates ("if client is chat-only, use formatted step-by-step trace") is the shipping default.
- **Q&A lives in the same transcript.** No separate table. The stage persists after the walkthrough so the coachee can ask questions freely and the coach answers grounded in HIS map. Coach emits `mark_walkthrough_delivered` + advance_stage only on his explicit readiness signal — not on the coach's initiative.
- **"Ask about my map" reopener deferred.** Spec calls for reopening this stage from the completed-map screen. Not built yet because we don't have a completed-map screen distinct from the in-progress one. When we ship one, the reopener becomes a form that flips `current_stage` back to `immune_system` and `walkthrough_delivered` to `true` (already delivered). One-file addition.
- **canTransitionTo still applies.** Backward moves to any stage remain legal, forward moves must be one step at a time. Since `immune_system` slots at index 6 (was `prioritize`), all downstream indices shifted by one; no external code references the numeric indices so this is transparent.

## ITC State Rebuild — Checkpoint A (2026-08-18)

- **Native tool use replaces the marker + extractor pipeline.** Coach turn runs `generateText` with `tools:` bound to a `TurnScope`; content actions become `itc_action_proposals` cards, immediate actions apply server-side through existing stage guards. See `src/lib/itc/coach-tools.ts`, `src/lib/itc/coach-turn-tools.ts`. Marker parser + leakage regex + extractor LLM are still on disk behind `ITC_PIPELINE=legacy` and deleted once Checkpoint D passes.
- **Rubric-at-proposal-time, not at accept-time.** Worry and assumption depth rubrics run inside the tool's `execute()`. A rejected proposal never becomes a card. The tool result returned to the model names what failed and instructs recovery — this text is invisible to the coachee.
- **Multi-step tool use with `stopWhen: stepCountIs(2)`.** The coach gets one recovery step after a rubric rejection, in the same turn. Cost: one extra model call on rejected proposals. Chosen over next-turn feedback for UX (one exchange instead of a dead beat). If cost becomes prohibitive, revert path: set `stopWhen: stepCountIs(1)`, delete the recovery event-emitter branch, and feed the rejection reason as an `[action rejected]` system message on the coachee's next turn (matches the legacy pattern).
- **Rubric-rejection cap = 1 per turn, enforced two ways.** `stopWhen: stepCountIs(2)` caps model calls. `scope.rejectionsCount` inside `buildCoachTools` blocks any further proposal tool calls after the first rejection, regardless of type. Belt-and-suspenders.
- **On rejection, coach ends on a question and cannot re-propose in the same turn.** The rejection tool-result instructs the model that the coachee's answer supplies the depth, not the coach's rewrite. Enforced by prompt only; if the model ignores it we add a post-step check that fails the turn.
- **Visible-reply policy on rejection: last step only.** If a rubric rejection fired, the coachee sees only the recovery step's prose. Step 1's failed-draft prose is suppressed. Without a rejection, all step texts concatenate.
- **Two new turn-event types: `rubric_rejected_proposal` and `same_turn_recovery`.** Rich payloads (rejected text, rubric scores, is-fear/first-person-felt/touches-identity flags, recovery prose, ends-with-question boolean, step-by-step texts) so live sessions can be audited for whether recovery questions actually land.
- **Preamble no longer teaches marker syntax.** Marker docs replaced with a short "state changes go through tool calls" section and hard rules against referencing rubrics/validation/UI in visible prose. Per-stage prompts still reference the old marker names — legacy still runs if the flag flips; delete at Checkpoint D.
- **`docs/coach-voice-and-tone.md` gained two sections.** "Never reference the interface" and "Never reference validation, rubrics, or rejection" — comprehensive banned lists for both. Every coach turn loads this file; new sections apply immediately.

## ITC Form-First Layout Amendment (2026-08-18)

- **Audit overreach — depth_score + attempts columns dropped, then reinstated.** Migration `20260818000003_drop_depth_and_recommend.sql` removed `depth_score` from `itc_worries` and `itc_assumptions` and dropped `itc_worry_attempts` on the read that no live code wrote them. That read missed the Form-First rewrite spec's requirement that Continue at the depth stages is rubric-gated. Without the columns, a shallow worry ("I'm afraid of wasting time") passed Continue trivially — the exact failure the excavation loop exists to prevent. Migration `20260818000004_reinstate_depth_and_attempts.sql` puts back `depth_score int (0-3, nullable)` and adds `attempts int not null default 0` to both tables. `itc_worry_attempts` remains dropped (attempts is a column now, not a table).
- **Form-First-pure rubric mechanism.** The coach never writes `depth_score`. A deterministic server pipeline step (`src/lib/itc/rubric.ts::scoreWorryDepth`, cheap utility-model `generateObject` with a 3-criteria binary rubric) runs on every worry save/edit, stores the resulting 0-3 score, and increments `attempts`. Same class as the dedup step: the LLM computes, the server writes. The coach's reaction prompt then receives the score as INPUT so it can excavate at the right depth in prose; the coach never mentions the score.
- **Depth-gate rule.** For advancement out of `worries` (and later `assumptions`): pairing rule always AND `depth_score = 3` OR (`depth_score = 2` AND `attempts >= 2`). The two-attempts-at-depth-2 escape hatch prevents locking a man out when the rubric edge-cases a genuine fear.
- **Reply-in-thread deleted entirely.** `postThreadReply` server action, `EntryThread` reply textarea, and the `itc-thread-focus` broadcast are all gone. Reply-in-thread was a fourth "change the map" affordance that misled users: typing a corrected entry into a reply put text in a chat message, the reaction pipeline treated the reply as if it were the revised entry, the coach acknowledged it — but nothing landed on the map. The map now changes via exactly three affordances: edit the input directly, tap a chip, ask the dock. `EntryThread` is pure render (prose + chips).
- **Inputs are always editable, all stages.** Dropped the `readOnly={!isActive}` gate on goal and behavior inputs. Backward edits from later stages never destroy downstream entries; the next coach reaction on the active stage sees updated map state naturally. `entry_edited` turn event now carries a `stage_at_edit` field so back-edit patterns are auditable.
- **Stage intros moved client-side.** `seedStageIntroIfNeeded` deleted. `STAGE_INTROS` lives in `src/lib/itc/stage-intros.ts` as pure static text with a `({ goal }) => string` signature; `map-canvas` renders the interpolated version every render. Legacy stored canned intros are filtered at render via `LEGACY_INTRO_PREFIXES`. This eliminates the stale-quote class of bug — the "Column 2 works against 'jumping jacks'" persistence bug can no longer recur because no coach-authored surface bakes map text into stored prose.

## ITC Form-First Layout Amendment — Checkpoint C (2026-08-18)

- **Excavation loop extended to Column 4 (commitments).** Same shape as worries: user writes in an inline-editable input (one per worry, 1:1 pairing rule); server pipeline runs `scoreCommitmentDepth`, stores `depth_score` (0-3) + `attempts` on `itc_commitments`, coach reaction receives the score as prompt input for its prose and never mentions it. Migration `20260818000005` adds the columns.
- **Refactored commitment rubric to 3 clean binary criteria.** Old shape returned `is_self_protective + is_first_person + passes` where `passes` was implicitly a compound (both above AND would-sound-strange-on-productivity-blog). New shape is three orthogonal booleans: `is_self_protective`, `is_first_person`, `is_not_productivity_platitude`. Score is the sum (0-3), same shape as `scoreWorryDepth`. No behavior change in the semantic bar — same three tests, cleaner counting.
- **Depth-stage reaction prompt is kind-aware.** The old prompt had worry-flavored examples throughout ("what part of you is on the line"). Now the depth branch splits by kind: worries push external → felt → identity; commitments push virtue → self-protection ("what are you keeping YOURSELF safe from?"). Same three-tier structure (shallow/medium/deep) with kind-specific example acknowledgments and excavation questions. Prevents the coach from asking "what fear" about a commitment or vice versa.
- **Renamed `justAdded.behaviorText` to `justAdded.pairedText`.** The paired context for a worry is a behavior, for a commitment is a worry, for an assumption is a commitment. The old name was worry-specific. The reaction prompt now labels the pairing correctly based on `kind`.
- **Continue gate for `commitments → assumptions`.** Pairing rule (every worry has a commitment) AND every commitment passes at 3/3 OR 2/3 with attempts ≥ 2. Deterministic — reads only the rubric-written metadata. Same rule as worries.
- **CommitmentsRow shows the paired worry AND behavior in the label.** Because the fear-flip-to-vow logic requires him to see what he's protecting himself from, the row surfaces both entries above the commitment input. Placeholder is `"I'm committed to never…"` to bias toward the self-protective form.

## ITC Form-First Layout Amendment — Checkpoint D (2026-08-18)

- **Excavation loop extended to Column 5 (Big Assumptions).** Full form-first flow now covers Columns 1-5: user writes, server rubric scores, coach reacts in prose, gate enforces depth. `scoreAssumptionDepth` (already in `rubric.ts`, previously unused) wired into a new `saveAssumption` server action. `depth_score` + `attempts` on `itc_assumptions` are populated by every save; Continue gate to `immune_system` blocks until every assumption passes at 3/3 or (2/3 AND attempts ≥ 2). No schema change — migration `20260818000004` already added the columns.
- **Many-to-many pairing keeps the ITC semantics honest.** Unlike C3 (worry→behavior, 1:1) and C4 (commitment→worry, 1:1), an assumption underwrites 1..N commitments via the `itc_assumption_commitments` link table. Real ITC maps often have one root belief keeping multiple commitments alive; forcing 1:1 here would drop information. UI: each assumption row carries a set of commitment chips the coachee toggles. `saveAssumption` clears links then reinserts atomically so the payload set is authoritative each save.
- **`saveAssumption` handles both add and edit through one action.** New assumption → `assumption_id` omitted from form → `addAssumption` inserts. Edit → `assumption_id` present → `updateAssumptionText` bumps attempts and clears the stale depth_score. `removeAssumption` is a separate destructive action; links cascade via FK.
- **Assumption-flavored depth prompt.** Replaces the generic "SCORE 0-1 / 2 / 3" placeholder in the depth-stage branch with kind-specific language about if-then form, first-person felt, and lands-in-identity-or-Big-Time-Bad. Shallow prompts push the "then" clause from forecast to identity ("if that happens, what does it MEAN about you?").
- **Depth-stage kind coverage complete.** The reaction prompt now has three specialized branches: worry (external→felt→identity), commitment (virtue→self-protection), assumption (finished-then→identity). The fallback branch is unreachable in practice; kept as a safety net.

## Goals Rebuild and Dashboard (2026-08-26)

Migrations `20260826000001_goal_source_and_split_cap.sql`,
`20260826000002_goals_rebuild_schema_and_rls.sql`,
`20260826000003_goal_needs_review_status.sql`.

- **Split cap over global cap.** Original `enforce_active_goals_cap_trg` capped active goals at 2 per user per quarter. `syncItcGoalToTracker` writes a goal when an ITC map is saved, but the tracker-link failure policy ("never block, log and retry") is right for transient failures and wrong for a structural cap that never resolves on retry. Fix: `goal_source` ENUM('user','itc') column + rewrite trigger to allow 2 user + 1 ITC (3 total) per quarter. `source='itc'` claims the third slot; `source='user'` insert is rejected at 2/2 user goals.
- **Backfill via `itc_maps.quarterly_goal_id`.** Rows created by `syncItcGoalToTracker` before the discriminator existed can be identified by the FK link in `itc_maps.quarterly_goal_id`. Backfill sets those to `source='itc'`; everything else defaults to `source='user'`.
- **Trigger fires on `source` change too.** Not just `status` + `quarter_start`. A source rewrite (`itc` → `user`) in the same active state would otherwise bypass the user-slot check. Cheap belt-and-suspenders.
- **Two-section /goals layout.** Regular goals (source='user') live in one section with full start-line / finish-line / how-you-know treatment. Adaptive Goal (source='itc') lives in a separate lean card that only renders when the coachee has an active ITC map. The Adaptive card does NOT display the goal text — the ITC map is the source of truth for that text, and duplicating it here would drift on edits. Card shows stage + behavior count + test count + link into the map. If no active ITC map, the Adaptive section shows an italic note; no CTA to build one (guys who want an ITC map find /itc; the goals page shouldn't recruit them).
- **`description` renamed to `desired_end_state`.** Both user-authored and ITC-mirrored goals use this column. User goals: their finish-line. ITC goals: the "I'm committed to getting better at ..." text. `current_state` / `how_youll_know` / `review_reflection` added as nullable columns; populated only for user goals. No backwards-compat alias; touched all 8 call sites atomically. Rationale: no legacy user cohort to preserve (product decision).
- **RLS narrowed from "community-mate read" to "leader-of-user read".** Goal text is more personal than a mission description and should not appear on community-facing surfaces (leaderboard, digests). Community peers no longer see each other's goal text (reversed for the People cards on 2026-11-13; see "People cards show goals and quarter missions"). Leaders retain read access via existing `is_leader_of_target()` helper — they see member goals for coaching context, which matches the visibility model the leader disengagement/corrections views already use.
- **UTC canonical quarters.** `src/lib/scoring/quarters.ts` is the single source. Per-user-timezone plumbing across three surfaces (missions header, goals page, quarter-end cron, dashboard goal bands) adds more complexity than it removes ambiguity for the edge case of a user near local midnight on the four quarter boundaries per year. Everyone shares the same UTC quarter. `<QuarterCountdown />` shared component on `/missions` and `/goals` headers so the days-left number is always identical.
- **`needs_review` as a new status value, not a boolean.** Daily cron transitions any active goal whose quarter has ended into `needs_review`. Alternative was a `needs_review_at` timestamp on `quarterly_goals`, but that adds a nullable column that most rows never use and needs a special-case in every status-filtering query. Enum value is cheaper and self-documenting. Trade: enum-value additions in Postgres require a separate DDL statement (`alter type add value`) that can't be wrapped in a transaction with other DDL — done in its own migration file.
- **Review prompt is nudge, not gate.** Non-blocking dismissible prompt on `/today` and `/goals`. "Not now" hides for the current render only; no persisted dismissed-flag. Prompt reappears on next visit until the coachee answers Yes / Partially / No. Design intent: keep the app moving, not force a modal.
- **ITC goals surface on the review prompt too, but with a different variant.** They can't be closed from `/goals` (owned by the ITC map). The review prompt for a source='itc' needs_review goal shows "Open the map" instead of the Yes/Partially/No buttons — points the coachee back to the ITC done-stage close-out flow.
- **Dashboard as separate route, cards independently Suspenseful.** New `/dashboard` route, linked from `/me` (one prominent card at the top) rather than added to the mobile BottomNav — the nav is at its 5-slot ergonomic cap and adding a 6th would break the layout ergonomics. Each card is a separate async server component wrapped in Suspense so the slowest query (usually the full-history composite trend) doesn't block the whole page.
- **Recharts as the chart library.** Client-only (server-rendered charts require additional plumbing), so each chart is a small `"use client"` component that receives shaped data from the server card. Themed via brand CSS tokens (`--color-primary`, `--color-pillar-*`, `--color-warning`) so the dashboard matches the rest of the app in dark mode.
- **Empty states are prose, not empty axes.** Every card, if data isn't rich enough to draw, shows one plain sentence explaining what will appear once history builds up. Rationale: a man in his first week should see a dashboard that looks intentional, not broken. Two-week minimum for the trend charts (composite, mission follow-through) so the line has enough points to be meaningful.
- **ITC status card uses the service client.** `itc_maps` + `itc_participants` live outside the main-app user RLS scope (they FK to `itc_participants.user_id` but the tables themselves have their own RLS pattern). Service client is the established access path for cross-table ITC reads (see `syncItcGoalToTracker` and friends).

## Goals follow-up: midpoint + split retrospective (2026-08-26)

Migration `20260826000005_midpoint_and_split_retrospective.sql`.

- **Midpoint check-in is goal-relative, not calendar-fixed.** A guy who joins the app in week 6 or 10 of a quarter still gets a proportional midpoint check-in (or skips it cleanly if there's <3 weeks of runway), instead of missing a fixed calendar week silently. `computeMidpointCheckAt(quarter_end, created_at)` computes the date at goal-create time; the daily cron and render-time checks are trivial date comparisons.
- **21-day floor rule (`MIDPOINT_MIN_RUNWAY_DAYS`).** A midpoint less than 3 weeks from quarter-end is meaningless — the retrospective is close enough. Return `null` and the prompt never surfaces for that goal.
- **ITC goals skip the midpoint entirely.** The ITC map has its own stage-driven cadence (walkthrough, prioritize, test_design, running, results, done). A separate midpoint prompt would be noise. Enforced at goal-create time in `syncItcGoalToTracker` (no midpoint written for `source='itc'`).
- **One freeform field, not a slider or a number.** Quarterly goals are heterogeneous: "deadlift 350" and "communicate better with my team" both live in the same table. A generic progress slider is meaningless for the second kind and a number is meaningless for the first without inventing the metric. Freeform ("Where are you at with it?") works for both and matches the coach voice.
- **Retrospective split into two fields.** `retrospective_what_happened` (concrete story) + `retrospective_what_learned` (extracted lesson) treats quarter-end as a real retrospective instead of a verdict-with-a-note. Verdict (Yes/Partway/No) still lands in `status` but sits below the two text fields in the UI. The old `review_reflection` column stays undropped for now — the split action writes to the new columns and leaves the old one null; a follow-up migration can drop it once we're sure the split fields carry the intent.
- **Retrospective fires 7 days before quarter-end, not on quarter-end day (`REVIEW_LEAD_DAYS`).** Waiting until the calendar boundary meant the coachee had usually mentally moved on. 7 days gives him a full final week with the quarter still live to reflect while the memory's fresh. Prior-quarter goals still transition unconditionally as a safety net for a missed cron run.
- **Partial index on the midpoint prompt trigger.** `quarterly_goals_midpoint_pending_idx` on `(user_id, midpoint_check_at) WHERE midpoint_check_answer IS NULL AND midpoint_check_at IS NOT NULL`. Almost all goals never simultaneously flip to "midpoint due but unanswered," so a partial index keeps the /today + /goals lookups cheap while never bloating.
- **Rejected: AI positive-reframing on the retrospective.** Proposed as idea 3 but pulled. Reflex reframing is exactly the therapist-voice failure mode the Dad Edge voice bans. If a guy writes "I bombed this quarter," a "here's the positive angle" reply gaslights him and teaches him to write reflections that seek validation. If we do add this later, the trigger has to be tight (explicit self-labeling, not "sounds negative"), the coach's job is to correct the overclaim (not reframe), and it never uses the word "reframing" in prompt or UI.
- **Nav promotion for Dashboard + Goals.** Both sit at the top of the desktop SideNav — planning/analytical surfaces above the daily-work items. Neither is added to the mobile BottomNav (5-slot ergonomic cap). Mobile users reach Dashboard via /me's top card and Goals via the "Manage goals" button on /missions.
- **`How you'll know` field dropped after one release.** Added in `20260826000002` alongside `current_state` + `desired_end_state`, then dropped in `20260826000004` after review: if the finish line is written specifically enough, the signal is baked into it. A separate "how you'll know" field only enabled fuzzier finish lines. Coach should push to sharpen the finish line, not add a field to compensate.
- **Voice/tone audit pass.** After the bundle shipped, one comprehensive read-through against `Assets/Voice and Tone/voice-and-style.md`: banned-word grep (clean), tightening of wordy or subtly abstract lines (e.g., "NINETY-DAY HORIZON" → "THIS QUARTER"; "Baseline captured" → "Baseline saved"; "trending compared to last quarter" rewritten to lead with the concrete condition; adaptive empty-state cleaned to match the "Goals" section rename). Every user-facing string on `/goals`, `/goals/[id]`, `/today` goal prompts, `/dashboard` cards, and the `/me` dashboard link was read against the voice guide.

## Coach Context Pipeline (2026-08-27)

Migration `20260827000001_coach_messages_metadata.sql`.

- **Provider pattern over monolithic assembler.** Old `context.ts` was 420 lines that fetched everything in one Promise.all and rendered one string. New shape is `src/lib/coach/context/` with 8 provider files + a small assembler + a registry array. Adding a context source (dashboard-derived trends, ITC status, features not yet built) is now: write one file, append to registry. No changes to assembler, no changes to prompts, no changes to existing providers. Extensibility is the whole point; the throwaway-provider test in `tests/coach/context.test.ts` is the load-bearing proof.
- **Cacheable-first ordering for prompt caching.** The assembler emits two strings: `cacheablePrefix` (identity/family/survey — content that changes weekly at most) and `volatileBody` (goals/missions/streaks/reflections/itc — daily churn). `send-message.ts` places the cacheable prefix immediately after the persona/method prompt and before the volatile body, so Anthropic's stable-prefix caching catches the largest amount of shared bytes across turns without needing explicit cache_control breakpoints. This is a "get it right by structure" choice — the SDK behavior does the caching automatically as long as the shared prefix is the same string.
- **`itc` provider is conditional, not gated by mode.** Returns null when the user has no linked itc_participants row or no in-progress map. Mission-mode and general-mode both get the ITC provider in the pipeline; the null-return keeps ITC-inactive users' contexts clean. This matches the spec's "context is uniform across modes" rule.
- **Survey provider skips the 15-question dump.** Full survey detail was 15 questions × ~30 chars each = ~450 chars of low-signal noise every turn. New shape: composite + delta + only questions where |delta| ≥ 1 (or, on baseline, questions scored ≤ 2 or with substantive notes). Full detail is one follow-up question away. Force-feeding it is context bloat for marginal marginal signal.
- **coach_messages.metadata as the audit trail.** JSONB column, written on the assistant turn insert. Shape: `{context: {providers[], tokenEstimate}, safety: {severity, categories}}`. The "what did the coach know when it said that" question is asked constantly during coaching-quality reviews — this row is the answer. Same purpose `itc_turn_events` serves on the ITC side.
- **Safety enqueue widened to medium.** Old code only enqueued high/critical (crisis). Spec: medium goes into `coach_flags_queue` for admin review with no change to the reply. This is now line 143-154 of send-message.ts. Low/none don't hit the queue — ordinary distress is coaching territory, not queue territory.
- **Allowance rework: never hard-block a marriage conversation.** Old buckets: `ok / warn (at soft cap) / block (at 2× soft cap)`, where "block" threw. New buckets: `ok (0-119) / notice (120-149, quiet indicator at 80%) / over (150-299, explicit "over your allowance" notice but coach responds) / block (300+, runaway-spend safety net only)`. The composer now only disables at `bucket === 'block'` — never at soft cap. Spec's exact framing: "never hard-block a man mid-conversation about his marriage."
- **General mode ships in the same release as mission mode.** Both prompts already existed in `prompts.ts` (systemBase('general') with OTFW method, hedge language, general-mode output contract; systemBase('mission') with the 5-criteria mission bar and single-purpose framing). Both go through the same context pipeline, same safety classifier, same allowance metering, same admin queue. No code difference beyond the mode string; the difference is entirely in the prompt.

  **Rollout recommendation.** Ship mission mode publicly first. Let it accumulate 2-3 weeks of real user traffic + admin-queue review. General mode is riskier because it has no natural "output shape" — a mission-mode reply is scored by whether the mission is concrete, actionable, and grounded; a general-mode reply is scored by "did it help him think about the thing he came here about," which is harder to see going sideways from a single output. Once mission mode has run in the wild and the /admin/coach-flags queue has been reviewed at least once, unlock general mode. This is a product decision, not a code gate; the code ships complete in Checkpoint C.

- **Admin queue filtering.** `/admin/coach-flags` now supports `?severity=` and `?status=` query params (all/medium/high/critical × open/reviewed/all). Default view is `severity=all&status=open` so admins land on outstanding work. Also surfaces the classifier's `flag_reason` string under the message and the conversation's mode badge — small additions that make the queue actually reviewable instead of just a wall of messages.
- **Transcript deliverable via scenario script.** `npm run coach:scenario -- <email> <mode> "<message>"` runs a real coach turn against a seeded user, prints the assembled context (which providers contributed + full context body), the reply, the mission suggestion if any, the crisis verdict, allowance state, and the metadata written to coach_messages. This is how coaching quality gets validated in-loop — the same pattern used for the ITC tool's coach output during that build. See scripts/coach-scenario.ts.

## Main coach voice split from ITC coach (2026-08-27)

New file `docs/main-coach-ai-patterns.md`. Voice-rules loader at `src/lib/coach/voice-rules.ts`.

- **Two-doc composition, not one.** The shared `docs/coach-voice-and-tone.md` is loaded by both coaches. The main coach loads an additional stricter doc (`docs/main-coach-ai-patterns.md`) via the composed `MAIN_COACH_VOICE` bundle. The ITC coach doesn't. Rationale: the ITC coach's voice is calibrated to a scoped surface (drafters + narrow reaction prose about specific map entries) and is working; adding open-conversational-space bans (dramatic openers, manufactured reversals, etc.) would over-constrain it for no gain. The main coach lives in a genuinely open surface (marriage, kids, work, business) and needs the stricter list.
- **Doc-inheritance beats prompt duplication.** Prior state: `src/lib/coach/prompts.ts` had its own PERSONA block that duplicated a subset of the voice doc. Any voice-doc update (e.g., the pronoun-from-context rule shipped 2026-08-26) never propagated to the main coach. New shape: `systemBase()` wraps every mode with `withVoiceRules()`, which prepends the composed bundle. One voice change now lands everywhere the doc is loaded, no drift.
- **Rejected: single doc with per-section flags.** Considered a shape where sections in the shared doc were tagged with something like `<applies to="main-coach-only">`. Rejected: adds parser complexity for one distinction, and blurs the "this is your voice" reading experience. Two docs, one loader that composes, is simpler.
- **Fragment-for-emphasis specifically called out.** Both transcript runs (mission + general) showed the model reaching for stacked-fragment cadence at the close ("Not big. Not performative."). Ban rule updated with concrete before → after rewrites so the model has a target to write toward, not just "don't do this."
- **Em-dash strip at the output boundary (`src/lib/coach/scrub-reply.ts`).** Prompt bans em-dashes but no prompt rule survives every generation. Deterministic scrubber on `reply.reply` before persist + return catches the residual. Deliberately narrow — only punctuation, not deeper voice violations. A scrubber can't tell an earned reversal from a manufactured one; that's a prompt concern.
- **PROMPT_VERSION bumped to v4-2026-08-27** so telemetry can attribute future behavior to the exact prompt after this significant voice change.

## Coach Context Pipeline follow-through (2026-08-27)

Transcript scenario runner (`scripts/coach-scenario.ts` + `tests/coach/fixtures/`).

- **Fixtures on disk, not DB reads.** Original runner hit Supabase, created a real conversation row, wrote user + assistant messages on every run. Coupled transcript output to whatever the DB contained, made runs non-repeatable, put real user data into any transcript pasted for review. Rebuilt: fixtures define user + provider blocks + user message, runner assembles the same shape send-message.ts produces in prod, calls Anthropic, prints. No DB reads, no DB writes.
- **Two initial fixtures:** `mission-steve-dinner` (grinder + kids-at-dinner scenario, tests goals + missions + reflections + family grounding) and `general-dave-two-fires` (returning member + marriage + top salesperson quitting, two-dimension test per spec).
- **DB-to-context path stays covered by `tests/coach/context.test.ts`** — 7 unit tests including the load-bearing extensibility check with a throwaway provider. Coach-reply quality (fixture-driven scenarios) and pipeline correctness (unit tests) are separate concerns tested separately.

## Context-Aware Help System (2026-08-24)

Global, page-specific in-app help. Static content generated offline from the app's real UI, run through a voice-compliance lint, and human-reviewed before it can be served. Widget mounted bottom-right on every authenticated page. Replaces the ITC "Ask the coach" dock; no free-form Q&A anywhere in the app.

- **Static over live.** Every alternative — a live LLM answering questions inline, a retrieval-over-docs bot, an inline coach reply — has a failure mode where the answer is confidently wrong and there's no gate before it hits a user. Static, pre-reviewed content is the only shape where a wrong instruction can't ship without a human catching it. Matches the discipline already applied to every other generated-content pipeline in this codebase (SMART reviews, drafter self-verify loops, etc.).
- **Content grounded to extracted elements only.** `scripts/help/extract-routes.ts` walks the App Router and pulls the exact string literals of interactive elements (buttons, form fields, links) into a manifest. `scripts/help/generate-content.ts` is prompted to describe only elements in the manifest — nothing else. If a label doesn't exist in the source, the model can't reference it. This is the hard guardrail against fabricated help text (spec §8.1).
- **Voice-compliance lint before the review queue.** `scripts/help/voice-lint.ts` scans generated `sections` against the banned patterns in `docs/coach-voice-and-tone.md` (em-dashes, therapy-speak, consultant filler, AI-signature vocab, praise language, "read as noun", etc.). Fails → row still writes with `voice_lint_passed=false` and shows in the review queue flagged; the APPROVE button is disabled for lint-failed rows so the reviewer must regenerate or edit. This is the enforcement point for spec §8.6.
- **ITC per-stage via CurrentHelpView context.** The ITC map canvas at `/itc/[mapId]` has one URL but many stages. Extraction identifies each `<Section>` by its `title` prop, matches against a stage list, and writes one manifest per stage keyed by `view_key`. At runtime, `map-canvas.tsx` publishes the active `map.current_stage` to a client context; the Help widget reads it and refetches when it changes. URL doesn't change, content does.
- **Coach dock deleted, not repurposed.** `src/app/itc/[mapId]/coach-dock.tsx` + `sendDockMessage` action gone. `dock_message` enum value in `itc_turn_events` retained for historical audit — same pattern as keeping `itc_maps.participant_id` after the auth migration.
- **Staleness detection reports, doesn't overwrite.** `scripts/help/check-staleness.ts` re-runs extraction and compares fresh `source_hash` against DB-stored `source_hash` per row. Mismatches land in `docs/help-content-stale.md` as a report; an admin must trigger REGEN via the review queue. Silent overwrites of approved content are worse than a stale row — a reviewer would never know that documented advice no longer matches the UI (spec §7).
- **Approval resets on regenerate.** ON CONFLICT the upsert in `generate-content.ts` (and the REGEN action) resets `reviewed=false` + `reviewed_by=null` + `reviewed_at=null`. New content, new approval required. Stops a stale approved row from lingering after the underlying UI changed.
- **Role-precise tagging over `role='all'` on single-role routes.** Admin-only pages tag as `role='admin'` even though only admins can reach them (the route's own auth guard already prevents non-admins from seeing them). Cleaner metadata, matches the query-ladder resolution shape.
- **Panel chrome is new, not the dock's.** Considered reusing coach-dock's slide-in shell verbatim per spec §6, but the dock also carried input + list-of-messages state we no longer need. New shell is simpler, still bottom-right anchored, roughly the same footprint.

## Resource Library (2026-10-14)

Part 1 of the Resource Library + Missions/Goals instruction. Settled with Larry and not reopened: Vimeo embeds only (no hosting or upload), PDF attachments only.

**Defaults from the brief (Jason may override):**
- **Flat course structure.** A course is an ordered list of lessons; no sections or modules. Admin UI says "lessons" to match what members see.
- **Visible to every community by default**, with an optional per-community restriction (`course_communities`; no rows = all).

**Judgment calls made during the build:**
- **"His active community" means every community he's in, not one picked community.** Members can belong to several communities and there's no "current community" concept anywhere else in the app (the leaderboard unions them). A course restricted to community B is visible to a man in A and B. Memberships count when `status='active'`, or `inactive` but still inside the 30-day win-back window, matching `shares_active_community()` and the read-only entitlement state. A man with no membership at all sees no courses, even unrestricted ones.
- **Entitlement is enforced in SQL too.** `has_read_entitlement()` mirrors `canAccess()` (full, or canceled within 30 days) and sits inside `can_view_course()`, so RLS refuses a lapsed man even if a future page forgets `requireAccess()`. Read-only (win-back) men can watch and download but the completion panel says progress can't be saved, the same rule every other write in the app follows.
- **Platform admins pass `can_view_course()` for every course.** That's what makes "Preview as member" work on drafts with the member's own pages and the request-scoped client. Member-facing queries still filter `is_published = true` unless `?preview=1` is present AND the viewer is a platform admin, so an admin browsing `/resources` normally sees exactly what members see.
- **Lesson PDFs up to 50 MB (2026-10-16).** Jason asked for 75 MB; both Supabase projects cap a single upload at 50 MB (Storage settings), so the app matches that instead of changing the project setting. Raising it later needs the project setting, the bucket limit and `MAX_PDF_MB` changed together.
- **PDF uploads go browser → Storage on a one-time signed upload URL, not through a server action.** Vercel caps request bodies at 4.5 MB and Next server actions at 1 MB by default; 25 MB PDFs can't pass through either. The server issues the ticket after the admin check, then `finalizeLessonFile` re-reads the stored object's real size and first bytes (`%PDF-`) and deletes it if either check fails. The bucket also enforces `application/pdf` and 25 MB itself, so a leaked ticket can't land anything else.
- **No storage.objects policies at all on `lesson-files`.** Not "admins only" policies: none. The service role is the only reader, and the one member path that asks it to sign is `/api/resources/files/[fileId]` after session + entitlement + RLS visibility + published checks. Signed URLs last 60 seconds and are issued with `download=<display name>.pdf` so the browser saves a sensible file name.
- **Download route lives at `/api/resources/files/[fileId]`, not under `/resources/`.** A static `files` segment under `/resources/` would shadow any course whose slug is `files`.
- **Vimeo links are re-checked with oEmbed on every lesson save that has a link**, not only when the link changes. One fast call, and it's the only way to notice a video that was deleted or had its embed domains changed since it was first saved. The live preview (CHECK LINK / leaving the box) uses the same function. The oEmbed request sends `Referer: NEXT_PUBLIC_APP_URL` because Vimeo answers oEmbed for domain-restricted videos only when the request names an allowed domain. Thumbnails are requested at 960 px wide.
- **The Vimeo player never reports back.** The iframe loads on click with `autoplay=1&dnt=1` and is not wired to any completion logic; completion is only the Mark as complete button (rule 3).
- **Rich text is sanitized on save AND on render.** `sanitizeDoc` holds stored JSON to the toolbar's node and mark set (paragraph, two heading levels, bullet and numbered lists, bold, italic, http/https links). Disallowed blocks keep their words as a plain paragraph instead of vanishing, so nothing an admin wrote is silently lost. `RichTextView` re-sanitizes whatever it's handed, so a row written before a rule tightened still renders safely. The member renderer is a server component; the Tiptap bundle only loads on admin pages.
- **Tiptap 3.31.0, pinned exact.** 3.32.0 was a day old at install time.
- **Toolbar heading buttons read H1 and H2** but store heading levels 2 and 3, so a course page keeps one real `<h1>` (the course title).
- **Drag-to-reorder is native HTML5 drag and drop plus up/down arrow buttons on every row.** No new dependency, and HTML5 drag doesn't fire on phones or for keyboard users, so the arrows aren't optional. Only the handle starts a drag, so a file's editable name still selects normally.
- **Resources nav item sits after Coach Larry**, and only renders when `hasVisibleCourses()` finds a published course he can see. **On a phone it's a card on `/me`**, the same way My Brave Man is reached: the bottom nav is at its five-item cap.
- **No reference screenshots were in the repo**, so the course and lesson pages follow the written description in the brief (logo + title header; Overview, Course Content and Next up cards; Next up moves above Course Content on mobile). Easy to adjust once the screenshots are shared.
- **The library card shows no "start here" badge on pinned courses.** Pinned only changes the order; the brief didn't ask for a badge.
- **Coach `courses` provider re-applies the visibility rule** on the service client (published + his communities), so a course unpublished or restricted away from him after he started it drops out of the coach's context. Titles and lesson counts only. Needed no change outside `providers/courses.ts` and one line in `registry.ts`, which is the pattern's test passing.
- **Seed course is a draft by default.** `.env.local` points at the production project, so `npm run seed:courses` creates "Patience Course" unpublished (admins review it through Preview as member). `--publish` and `--community <slug>` are explicit. Video is Blender's Big Buck Bunny (Creative Commons, public on Vimeo); PDFs are generated by the script.

## Missions and Goals Restructure (2026-10-14)

Part 2 of the Resource Library + Missions/Goals instruction. Settled with Larry and not reopened: no hard goal cap (the app recommends one or two); weekly missions move to two per week under each of B, R, A, V, E; Movement, Action and Network stop taking missions (daily check-ins unchanged); goal-linked missions get their own section.

**Defaults from the brief (Jason may override):**
- **Goal-mission cap: five per week in total**, shared across all active goals. Ten domain slots plus five goal slots keeps the 15-mission weekly maximum Larry described.
- **Goal pillars limited to B, R, A, V, E**, the five mission domains. The ITC pillar picker gets the same restriction so ITC-synced goals stay consistent.

**Checkpoint C (dry run, nothing written):** `npm run migrate:mission-structure` reads every mission, goal and ITC map and reports what the new rules would say about it. `--apply` refuses to run; there's nothing to apply until the per-goal decisions are made. Week boundaries reuse the live trigger's rule (`date_trunc('week', target_date)`, Monday to Sunday), and rolled-over and abandoned missions don't count, same as today. Test accounts are left out of the counts unless `--include-test-accounts` is passed.

**Found in the dry run:** the slot grid that shipped 2026-08-31 (`weekly-planner.tsx`) stamps every no-goal "BRAVE MAN MISSIONS" mission as Bond, because that section never asked for a pillar. 67 missions from 4 men carry a placeholder Bond, not a chosen one, and they account for nearly every over-cap "Bond" week in the report. The new page sorts no-goal missions into domain rows by pillar, so this would show up as five Bond missions in one week. How to display them is open for Jason (see the checkpoint C summary); no row changes without his call, per rule 5.

**Checkpoint C decisions (Jason, 2026-10-14):**
- **Placeholder-Bond missions get their own "earlier missions" list.** No-goal missions created before the restructure ships show in a separate list for their week, not in the Bond row. No mission row changes and no score moves. The cutover is the moment the new trigger migration runs, stored in the DB (see checkpoint D) so the page doesn't guess.
- **Jonah's Movement goal is left alone.** It's last quarter's, already in review, with no missions; it closes through the normal quarter-end flow. Only new goals (and pillar changes on existing ones) are held to B, R, A, V, E.

**Checkpoint D/E judgment calls (2026-10-15):**
- **Caps are checked on placement, not on every write.** The trigger runs on insert, a move to another week, a goal↔domain switch, or a row coming back from rolled_over/abandoned. Editing, completing, or moving a mission inside its own week skips the check. That's what makes grandfathering real: a man with seven goal missions in an old week can still finish and reschedule them; he just can't add an eighth.
- **Goal missions take the goal's pillar in the trigger** (`new.pillar_code := goal.focus_area`), so no path can file a Vitality-goal mission as Bond. The goal must be his and active or in its quarter-end review week; otherwise "That goal is closed, so it can't take new missions."
- **Retired-pillar rules only fire on insert or a pillar change.** Jonah's Movement goal stays as it is, and so would any old mission. Goal missions under a goal on a retired pillar (only his, in review) are allowed: the rule is about domain missions.
- **The trigger's errors are codes, the app writes the words.** MESSAGE is readable on its own; DETAIL is a code (`mission_cap:domain:B:2026-10-19`) that `friendlyMissionError()` turns into "…this week / next week / the week of Oct 26" relative to his own timezone. Every write path calls it, so a raw Postgres string can't reach him.
- **Earlier no-goal missions can't be carried forward.** Their pillar is the old planner's placeholder Bond; copying one would file a new mission under a domain he never chose. He's told to add it again under the right domain. Closed-goal missions also hide → NEXT WEEK (the goal can't take new missions).
- **→ NEXT WEEK now shows its error.** Before, a refused carry did nothing visible. The rollover rule ("blocked with a plain message naming the full slot, and the mission stays where it is") needed the message on screen; the source row is never touched.
- **Coach suggestions name a goal by number, not id.** The new `mission_slots` provider lists his open goals as 1, 2, 3…; the model returns `goal_number`; the server maps it. The schema's pillar enum is now only B/R/A/V/E, so the model can't produce a Movement or Network suggestion at all. A suggestion into a full slot gets one retry with the reason; if the retry still doesn't fit, the card is dropped and a plain sentence naming the full slot is appended. Older stored suggestions without a goal still render and accept (as domain missions; an old Movement card now gets the retired-pillar message). PROMPT_VERSION → v5-2026-10-15.
- **The mission-slots context is its own provider** rather than a change to `missions.ts`, so the briefing the coach gets and the check its suggestion faces are built from the same `loadCoachMissionPlan()`.
- **Goals on /missions: every open goal, no `.slice(0, 2)`.** Includes goals in their review week, since the trigger accepts missions under them. Missions under a goal that has since closed show in a small "Closed goals" card so they can still be completed.
- **The soft note counts all active goals this quarter, ITC ones included**, and appears once he already has two (i.e. as he adds a third). Color is the warning token, not the danger token: it's advice, not an error.
- **Hidden onboarding goal/mission steps were updated too** (five-pillar pickers, errors surfaced). They aren't in the live flow, but they're still routable.
- **The migration is tested inside a transaction that always rolls back** against the live schema (27 cases: third Bond, sixth goal mission, carry into a full slot, retired pillars, closed goal, pillar inheritance, third and fourth goals allowed, grandfathered week still editable/completable/movable within itself). It's applied only together with the code deploy: the old planner stamps every no-goal mission Bond, so with the new trigger live and the old page still serving, men would hit "two Bond missions" after two entries.
- **Help staleness:** `/missions` (and `/me`, for the Resources card) are flagged. `/goals` is not: the extractor sees the same buttons and fields, and its current help text never mentioned the old limit. Regeneration into the review queue runs at deploy, so approved help doesn't get swapped for text describing a page production isn't serving yet.

## Course sections (2026-10-16)

Jason asked for lessons grouped under titled sections, like the Dad Edge course pages ("Course Introduction", "Part 1: Become a Master Communicator"), chosen per course, with existing courses left flat.

- **A switch per course, off by default.** `courses.uses_sections` is false for every existing course, so nothing about them changes. It's offered when creating a course and can be switched later from the course's edit page, because a course often outgrows a flat list after it's built.
- **Switching on never loses a lesson.** Existing lessons go into one section called Lessons, which the admin renames. Switching off keeps every lesson in the order members saw, as one list, and deletes only the section titles. Both run in one database function so a half-switched course can't exist.
- **`sort_order` restarts inside each section.** Course order is section order, then lesson order. One helper (`orderLessons()` in `src/lib/resources/progress.ts`) builds it, and Next up, Previous/Next, the lesson number and the library cover all read from it.
- **Only empty sections can be deleted.** The database enforces it (foreign key with no cascade from section to lesson). Deleting a section with its lessons is one click from losing members' progress; moving or deleting the lessons first is deliberate.
- **Sections move by arrows, lessons by drag or arrows.** Nesting two drag-and-drop lists makes drags ambiguous. Moving a lesson to another section is a SECTION picker on the lesson's edit page, and the lesson lands at the end of that section.
- **Members never see an empty section.** An admin can set up "Part 3" before its lessons exist without members seeing an empty card.
- **The lesson's own section must belong to its course,** by a composite foreign key `(section_id, course_id)`, so no code path can file a lesson under another course's section.

## Help publishes itself (2026-10-16)

Jason: "I don't want to have to approve the help. Just roll it out automatically and hide the approval page." This replaces the human review gate from the Context-Aware Help System entry above.

- **The voice lint is now the gate.** A generated draft that passes `scripts/help/voice-lint.ts` is written live (`reviewed=true`, which now means "published"). A draft that fails is never written. The model gets three tries per page (`firstCleanDraft()` in `src/lib/help/publish.ts`); its output sometimes doesn't match the schema, and that counts as a try too.
- **A page whose drafts all fail keeps its current help** rather than losing it. Under the old flow a regeneration set the row back to unapproved, so a page lost its help between a UI change and someone approving the new text. Now the old text stays until a clean draft replaces it, and the failure shows in the job's errors on `/admin/jobs`.
- **What still guards the text:** it can only describe controls extracted from the page's own source, it uses their exact labels, and it passes the voice lint. What's lost is a person catching help that's grounded and on-voice but wrong about what a control does.
- **En dashes become hyphens instead of failing a draft.** The model writes ranges like "1–10", and pages failed three tries in a row over it. Jason: "Sometimes things just have hyphens in them." `withHyphens()` swaps each en dash for a plain hyphen before the lint, which keeps the voice rule (no en dashes in copy) without throwing the draft away. Em dashes still fail and get a fresh try, since they stand in for a sentence break.
- **The nightly job also fills in pages that have no help**, so a new page gets help the night after it ships with no one running `help:generate`.
- **`/admin/help-content` is hidden, not deleted.** It's off the admin menu and the Overview tile is gone, but it still works at its address for fixing a page's help by hand.
- **The waiting drafts that passed the lint were published** by migration `20261016000003`. Drafts that failed it stay unpublished until the next run replaces them.

## Next up lives in the lesson (2026-10-16)

Jason: the Next up card on the course page doesn't make sense, since from there a member obviously starts at the first lesson, and Next up belongs at the end of each lesson when there is a next one. The course page now has only the Overview and the lesson list. Each lesson ends with a Next up card for the following lesson in course order (section order, then lesson order), and nothing on the last lesson. The "first lesson he hasn't finished" helper (`nextUpLesson`) had no other caller and is deleted.

## Stripe billing (2026-10-23)

Jason wants paid sign-up to run itself: link a Stripe product to a community, and Stripe payments add, suspend and end memberships with no admin in the loop. His answers, in his order:

- **Sign-up lives in this app** at `/join/<community slug>`. The page collects first name, last name and email, then sends him to Stripe Checkout for that community's product. The name comes from our form, not from Stripe.
- **Payment happens on our page** (2026-10-23, Jason: make it look like it's all happening in the app). Stripe's embedded Checkout puts its payment form inside `/join/<slug>` after he gives his name and email, rather than sending him to Stripe's site. Chosen over building our own card form from Stripe's card fields: the same in-app feel, while Stripe keeps handling card checks, Apple and Google Pay, promotion codes and receipts, and card numbers still never touch the app. Without the publishable key it falls back to Stripe's own page, so sign-up never breaks while keys are being set up.
- **One Stripe product per community** (`communities.stripe_product_id`, unique). Checkout uses the product's default price, so switching a community from monthly to annual is a Stripe change, not an app change.
- **Accounts match on email.** A payment from an email we already have joins that account; a new email gets a new account and the invite email (set a password). A man who comes back after cancelling gets his old account switched back on and a "you're back in" email, never a second account.
- **Billing is per membership, not per user.** Each membership records its own Stripe subscription and billing status, so a man can pay for two communities and cancel one. Today everyone is in one community, but nothing here assumes it.
- **Stripe never touches what it didn't create.** Memberships an admin added by hand (`billing_source = 'manual'`) and users marked comped or managed by hand keep working exactly as now. Stripe only changes memberships whose `billing_source` is `stripe`.
- **Cancelling ends access the day the paid period ends.** Stripe sends the cancellation when the period runs out, and the membership ends then, with no 30-day read-only window for Stripe-billed memberships. The 30-day window still applies to manual cancellations.
- **A full refund ends access straight away.** The app cancels the subscription in Stripe right then. A partial refund changes nothing.
- **Failed payments: Stripe sends the emails, the app shows a banner.** Stripe's own emails (failed payment with an update-card link, card expiring, receipts, cancellation) cover the money, so a man never gets the same news from two places. The app sends only access emails: the invite and "you're back in". During Stripe's retries he keeps full access and sees a banner linking to Stripe's billing page. When the last retry fails, Stripe cancels and the membership ends. Recommended Stripe setting: Smart Retries, 4 tries over 2 weeks, then cancel the subscription.
- **Admins see failed payments** on `/admin/billing`: everyone past due, with community and how long since the payment failed.
- **Members manage billing in Stripe.** A Manage billing link on `/me/profile` opens Stripe's customer portal to change card or cancel. Hands-off by design.
- **Trials and coupons come from Stripe.** Checkout allows promotion codes; a trial counts as full access, and a trial that ends without a card is a normal cancellation.
- **A failed welcome email never undoes a payment.** The membership stands and the failure is listed on `/admin/billing` for an admin to resend the invite. Found in the test-mode run: when the invite failed, the handler stopped, and Stripe's retry then found a finished membership and never sent it, so a man would have paid and never got his set-password link.
- **Every Stripe notification is recorded once** (`stripe_events`, keyed by Stripe's event id), so a retried delivery can't send a second invite. The webhook re-reads the subscription from Stripe rather than trusting the order notifications arrive in.

## Agents confirm Supabase CLI writes with SUPABASE_AGENT_CONFIRM (2026-12-11)

Supabase CLI 3.5 refuses statements that can write when an agent runs it, unless given `--yes`, and says to ask the user first. Jason chose an opt-in over running the probes and migrations himself.

- **`--yes` only with `SUPABASE_AGENT_CONFIRM=1`**, never by default, so the CLI's question still stops any write nobody meant.
- **On production it also needs `MIGRATE_PROD_CONFIRM`.** A code review pointed out that a variable set once in a shell for the dev probes would otherwise skip the CLI's prompt on a production migration too. Production keeps both of its checks: the typed or confirmed project id, and CLAUDE.md's conditions.
- **The same CLI cuts error messages at about 1,000 characters**, which broke the probes' report; see FM-19.

## Installable app and push notifications (2026-12-11)

Built from the AiMS-HQ write-up of how they made their app installable with notifications switched on from the profile. Where this app differs:

- **The manifest `id` is `/today`, not the bare origin.** The manifest shipped without an `id`, so browsers have been using `start_url` (`/today`) as the app's identity. A different `id` would turn every existing home-screen install into a different app. `start_url` stays `/today`: a signed-out member opening the app already goes to sign-in from there, so the write-up's `?source=app` marker has nothing to do here.
- **The service worker does notifications only: no fetch handler, no cache.** Safari runs the worker in the page's process, and a worker that answers page loads can take pages down with it. Every page is a man's private data, so nothing is kept on the device. A test fails if a fetch handler or cache call appears in `public/sw.js`.
- **Only the test notification is sent for now.** Automatic emails are paused (2026-12-02), and push for the same reminders is a product call, not a side effect of building the plumbing. The bell's kinds can each be sent with `sendPush` once Jason picks which ones.
- **No launch screen and no scheduled push.** Both were optional in the write-up. The window shows the black background colour while `/today` loads.
- **A shared device moves to whoever turns notifications on there, and signing out unsubscribes it.** A shared family computer must never show one man's notifications to another. Every sign-out button goes through `SignOutForm`, which unsubscribes the browser before asking the server anything; a source guard fails a bare `/logout` form. Sessions also end without that button (expiry, signing out elsewhere), so the signed-in shell unsubscribes a browser whose device the server doesn't hold for the person signed in now.
- **Platform admins can't read anyone's devices.** They can read `push_log` (outcomes only, never message text) to see whether sends work.
- **Endpoints are untrusted input.** The browser hands us a URL and the server calls it, so only the browsers' own push services are accepted, when saving and before every send. The write-up's list was out of date: current Chrome subscribes on `jmt17.google.com`, not `fcm.googleapis.com`, which a browser check against dev caught before release. Google's numbered `jmtNN.google.com` hosts are accepted on their `/fcm/send/` path only; other google.com hosts and paths aren't.
- **Separate VAPID key pairs for dev and production.** Production's pair is in Vercel (Production and Preview); dev's is in `.env.local`. Neither ever changes once devices use it.

## Monthly hosting cost page (2026-12-19)

Jason wants to see what the Dad Edge Brave Man Tribe costs to run each month, now that it has its own Anthropic key.

- **The calculation (Jason, 2026-12-19):** tokens are the community's own key, in full. Hosting is the Vercel bill × share, and the database is $50 × share, where share = the community's men ÷ all men. He first wrote the fraction the other way up (all ÷ Tribe), which would charge more than the whole bill; he confirmed this version.
- **Who counts:** active memberships in active communities, each man once, with platform admins left out of both counts. Community leaders count. A man in two communities counts in both communities' numbers but only once in the total. This is a membership count, not the key's "first community" rule, because the share is about who's served.
- **Every community with a key gets a page section,** not just the Tribe: a community appears once `ANTHROPIC_API_KEY_<SLUG>` is set and the job runs.
- **Tokens are filtered by API key, not workspace.** Jason asked for "the key associated with this community". The job finds that key's id by matching it against the hints in Anthropic's key list, so nobody copies ids. Each month remembers every key id it has used (`token_key_ids`), so rotating the key mid-month still counts the old key's spend for that month.
- **Stored, not fetched on each page view.** The daily cron writes this month and last month (both providers revise recent days). The page reads only the table, so it loads fast and doesn't depend on either API being up. REFRESH NOW runs the same job.
- **Finished months are frozen:** their member counts and database figure stay as they were. A new database figure applies from this month on. Costs for last month are still refreshed, since Vercel and Anthropic finalise late, but only if last month was already tracked: the first run starts with the current month instead of inventing a month from before the key existed (the Tribe's November usage went through the main key).
- **The ranges never run past now:** tokens up to the current hour (Anthropic reports whole hours) and Vercel up to the start of today (it reports whole days). Both calls time out after 30 seconds, because the job shares the daily cron with other jobs.
- **A database read that fails stops the run** before anything is written, so it can't unfreeze a finished month or overwrite good numbers with nulls.
- **A failed fetch keeps the last value and shows the error** on that month, so one bad night doesn't blank the page. A month whose source never loaded shows "not available" and no total, rather than counting it as zero.
- **Cents with fractions.** Anthropic reports cents to six decimals, and a share of a few dollars needs them; values are rounded only for display.
- **Keys:** `ANTHROPIC_ADMIN_KEY` and `VERCEL_BILLING_TOKEN` are production only. The admin key can manage the whole Anthropic organization, so it's used only for reads, through the official SDK: the key list, and the cost report for the community's key and for every key in the organization. Locally the job has no keys and the page stays empty.
- **No Supabase API:** Supabase has no billing API, so the database line uses the figure set on the page.
- **The whole app first (Jason, 2026-12-20):** he wants each month to show what the app costs to host in total, then the Tribe's part of it. The app's total is tokens across every key in the organization plus the whole Vercel bill plus the database figure, and each community's line adds its percent of that total. "Every key" is the whole Anthropic organization, so any other use of that organization would count as the app's; the page labels it that way. The app's line takes its figures from the month's most recently refreshed row, so a community whose key was removed can't leave a stale app total behind, and errors from the Vercel and all-keys fetches show on the app's line. The app's tokens are fetched once a month per run and stored on every community's row for that month, rather than in a new table, because the page only ever shows them beside a community.
- **The Tribe is its own community only (Jason, 2026-12-20):** in production the Tribe community has only platform admins as members; its men are in the three Braveman groups. Asked whether those groups should share the Tribe's key and share, he chose to keep it to the Tribe community, so its share is 0% until men join it.

## A community's own Anthropic key (2026-12-19)

Jason set up a separate Anthropic workspace and key for one community, so its AI usage is billed and capped on its own.

- **Where the key lives:** in Vercel, as `ANTHROPIC_API_KEY_<SLUG>`, not in the database. A key in a table is one permission mistake from being readable; an env var is only on the server. The name comes from the slug, so there's no new table or migration. Renaming a slug means renaming the env var; until then that community quietly goes back to the main key.
- **Which community a call belongs to:** the member's first-joined active membership in an active community, the reminders' rule (`/missions` and the week lock also count inactive communities; a man whose first community was archived bills his next one). Ties on `joined_at` go to the lower community id: platform admins were added to every community in one insert, so their dates tie, and without a tiebreak their calls could switch keys. A man in two communities is billed to the one he joined first.
- **Which member a call is for:** the member named by `withMemberKey()` if any, else the signed-in member. The coaching-fit check names the mission's owner, so a leader opening a man's page, or the cron, bills the man's community, not the leader's or nobody's. Admin tools that act on many members (every job run from `/admin/jobs`, help regeneration) run under `withMainKey()`, so they bill the main key even when the admin's own community has a key.
- **Swapped in the provider's fetch, not at call sites:** all 34 calls go through `mainModel()`/`utilityModel()`, and one routed fetch on the provider covers them and any written later. The source guard that every model call goes through model-config still holds.
- **Fails over to the main key:** if the session or membership lookup throws, the call uses the main key. A lookup problem moves cost; it never stops the coach. A wrong community key isn't masked: those calls fail with Anthropic's error, which is visible.
- **Cost:** one signed-in-user check per request (shared by its model calls), and a membership lookup cached for five minutes per member per server instance.

## Morning reminder pushes (2026-12-11)

Jason asked for two push reminders: Sunday-morning mission planning, skipped once next week is planned, and a reminder the day after a mission was due if it's still open, grouped so a man doesn't get a pile of notifications.

- **8 AM in his community's time zone, at most one push a morning.** On a Sunday with both, they go out as one notification ("Set your missions for next week, and close out the 2 from yesterday that are still open."). Several open missions are one notification with a count, never one each. One mission is named, cut to 60 characters.
- **The community's time zone, not `users.timezone`.** Mission dates and the week lock run on the community's calendar, so "yesterday" has to match what `/missions` shows him. For a man in more than one community, it's the one he joined first, the same default as the Community page. `/missions` (`getEditWindow`) used whichever membership the database returned first, which isn't stable; it now orders by `joined_at` too, so the page and the reminder agree. His edit grace is the largest across his active memberships, as the week-lock trigger counts it.
- **"Planned" means one mission of his own in next week.** Challenge missions don't count: joining a challenge creates them for every week, so they'd hide the reminder from a man who hasn't planned anything. Carried-forward missions count; he chose them.
- **"Due" is a mission's last day** (`target_date`). A multi-day mission is reminded once, the day after its last day. Challenge missions are included, since he can still tick the days he did. Planned and missed missions both count as open (the nightly job marks missions missed two days after their last day). No reminder when yesterday's week is already locked, because he couldn't complete it.
- **Its own hourly cron, `/api/cron/push-reminders`.** The team is on Vercel Pro now, so hourly schedules are allowed again. `/api/cron/hourly` stays unscheduled: turning it on would also start the daily-reminder bell rows and the mission-day nudges, which nobody asked for.
- **Push only, no bell row and no email.** A member without notifications on gets nothing new. Automatic emails stay paused.
- **A send record stops repeats.** The job writes `push_reminders_sent` (member, local date) before it sends, and the key makes an overlapping run a no-op. If a send fails after that, it isn't retried that day. The table is server-only: RLS with no policies, probes PR1 to PR4.
- **Missed runs catch up until noon.** A member who hasn't had the morning's reminder is picked up by any run from 8 to 11:59 AM his time. A code review pointed out that a run handling a whole time zone at 8 AM could time out part way, and with an 8-AM-only check the rest would never get theirs. The route also has 300 seconds and handles five members at a time. A manual run from the job runner (`POST /api/cron/run?job=push-reminders`) catches up the same way and never sends outside that window.
- **A community time zone the date library can't read skips its members, not everyone.** The admin form accepts any text there; the job reports those members as errors and carries on.
- **No opt-out per reminder yet.** TURN OFF on the profile stops all of them on that device.
- **Monday catches the man who let Sunday go by (added the same day, Jason's call).** At 8 AM Monday, a man with no mission of his own in the week that just started gets "Plan this week." on the same rules as Sunday, folded into the same notification as Sunday's open missions. A combined notification opens the week the open missions are in (last week, on a Monday); /missions links forward from there. The wording says "none of your own missions", because a man in a challenge already has challenge missions in his week. Tuesday onward, nothing more: the open-missions reminder takes over.
- **Samples go only to the admin who asks.** "Sample reminders (to me)" on `/admin/jobs` sends one of each reminder, built by the same code with made-up missions and marked "Sample:", to the caller's own devices. The production push keys live only in Vercel, so this is how a reminder gets checked on a real phone. Samples are logged as `sample`, not as the reminder's kind, so push_log counts of real reminders stay true. They never touch the device rows: a code review pointed out that six failed sends in a row (a bad key, a push service outage) would otherwise delete the very device being checked.

## Production deploys without per-run approval (2026-12-11)

Jason, in chat: "You have approval to merge when CI is green and deploy any production databases. Make that a rule." And: "I want you to run a code review every time and fix the errors before you do a production deploy." Until then every production migration run was his to approve, every time (FM-5).

- **The code review replaces his per-run approval.** Every production deploy (migration, merge to `main`, production redeploy) is preceded by a code review whose findings are fixed or answered and listed in the PR.
- **Migrations run before the merge, so they must work with the code already live.** Adding is fine; dropping, renaming or tightening something the live code uses still goes to Jason, because between the migration and the deploy production would be broken.
- **The rule can't approve changes to itself.** PRs that change CLAUDE.md, the migrate command or its target and CLI guards, or CI workflows still need Jason's approval. A code review of this rule's own PR raised it: otherwise a later PR could drop the review step and merge itself under the approval it removes.
- **/ship and /steward keep their never-merge rule.** The pre-approval covers merges done outside those workflows.

## Automatic emails paused (2026-12-02)

Jason wants the app to send fewer emails; after seeing the list ("Just stop them all for now") every automatic email is paused with one switch in `src/lib/email.ts`. Account emails stay on, because without the invite or a password reset nobody can get in. The jobs keep running so the bell, the stored digests and the Coaching page are unchanged, and turning email back on is one line. Which emails come back, and how often, is still to decide.

## Stripe billing: linking existing members (2026-12-02)

Cory Thorne and Parker Bowden cancelled in Stripe and kept full access: every member had been added by hand, so Stripe's notifications reached the app and were ignored. Jason asked for existing members to be connected to what they pay, starting with the Business Owner Brotherhood only.

- **Match on email, then product.** The customer's email finds the account, as at sign-up. Men in one community pay for different products (Brotherhood members pay for the Brotherhood, the Boardroom Mastermind, the Business Owner Mastermind or the Accelerator), so a community lists the products that count for it in `community_billing_products`, beside its sign-up product. Jason's list for the Brotherhood; "Alliance + Braveman" doesn't count there, so Al Whitney stays managed by hand.
- **Only active memberships are linked.** An old subscription never switches a man back on; coming back is the sign-up page's job.
- **No match, no change.** A man with no matching subscription (comped, paying another way, staff) stays managed by hand and Stripe never touches him. Jason: Paul Sweeney and Taylor Gustafson stay as they are; John Tomacmol is staff.
- **When Stripe ends a comped man's last community, his account ends too.** Before this, a hand-managed user always kept his own status, which would have left him with full access and no community. A comped man still in another community keeps his status.
- **Today's members are linked by a generated migration,** not by waiting for their next invoice: a cancellation that lands first would otherwise go unseen. The script only reads; the migration goes through `db:migrate` like any other production change.
- **Cleared by hand the same day:** Cory Thorne, Dan Evans, Jeff Martin and Cory Yates canceled (their payments had stopped); Parker Bowden to be switched off Dec 13, ahead of his paid period's end on Dec 16.

## Challenges (2026-10-27)

Jason wants challenges a community can opt into: a leader sets a domain, a mission, the days, how many days a week count, and start and end dates, and members who opt in get the missions made for them. His answers, and the calls that followed:

- **Leaders and admins both create them.** Admins do it from Admin > Challenges, a page in the admin panel with the community picked in the form (Jason, 2026-10-27: a Challenges page in the Admin module, no new item in the left-hand menu). Leaders have the same form in the leader panel for their own communities.
- **Admins can join too.** They're active leaders of every community, which is all joining needs.
- **Joining late is fine.** His first part week counts, with its target cut to the days left (join Thursday on an all-three M/W/F challenge and that week asks for Friday only).
- **Success means hitting the target every week,** but missing a week doesn't put him out. He keeps going and the board shows the miss; dropping a man the moment he slips is when we'd lose him.
- **He marks each day; the week completes itself.** First built as one COMPLETE a week (Jason: don't create new ways of doing things in the UI), with the challenge's days lit in the mission's day row. Jason, same day: that reads as if he'd done every day the moment he joined, and nobody can tell which days he did. Now the same M T W T F S S row starts empty and he taps a day once it's done; the mission completes itself at the week's target and has no COMPLETE. It's the row every mission already has, so it isn't a new kind of control, but on a challenge mission a lit day means "did it" rather than "plan to". A day still to come can't be marked, which also settles completing early. The database derives the status from the marks (`challenge_ticks_trg`), so COMPLETE can't be forced around it. Still the honour system for whether he did it.
- **It counts toward his normal missions,** taking one of the two slots in its domain, and it may push that domain over two when he joins. The limit is there to stop a man overloading himself, not to block a challenge his leader set. One point a week on the leaderboard, like any mission, so a daily challenge doesn't swamp the scores.
- **No coaching on challenge missions.** The coach doesn't score or rewrite wording the leader wrote; the member can't edit it either.
- **Opting out is his choice of two:** remove the challenge missions from today on, or keep them as regular missions.
- **Editing stays cheap.** Name and wording can change any time, and new wording flows to upcoming missions. Days, dates, target and domain lock once anyone has joined, which rules out reshaping missions people already have; to change those, delete the challenge and set a new one.
- **The community sees everyone's progress** on a Challenges tab under Community: one square per week per member, perfect runs first, a finisher mark at the end (counted in days since 2026-10-29, see "Challenges: counted in days"). The tab only appears while there's a challenge to show, and the join card is the only addition to Today and Missions, so nothing is cluttered when no challenge is running.
- **The database holds the line on the cap.** Because challenge missions skip the two-per-domain check, the mission trigger checks each one against its challenge (joined, matching wording, domain and days, inside the dates, one a week) so a challenge mission can't be forged to get round the limit. Probes CH1 to CH16.

## Challenges: counted in days (2026-10-29)

Ahead of a 60-day, every-day burpee challenge starting November 1, Jason: a man missing a day should not cost him the whole week; the board should tally days. A man who does 57 of the 60 days should show 57. His calls, and what followed:

- **The board ranks by days ticked,** not weeks hit and not "perfect runs first". The weekly squares stay, each showing that week's days, so the week-by-week picture isn't lost, and a ★ still marks a man who hit every week's target. Today counts against him only once he's ticked it, so the board doesn't show a miss at breakfast.
- **A day can be ticked until his community locks that week** (Jason: "as long as the current week is open"). That's the lock check-ins already use (three days after the week by default), so Monday's forgotten Sunday still counts and nobody back-fills a month. The database enforces it, ticks and unticks alike.
- **The weekly mission and its point stay,** completed by the ticks as before. A week completed by ticks inside the lock window isn't logged as late: the lock is the deadline, and a man who ticks Sunday's burpees on Monday shouldn't lose the point for it.
- Built on the day ticks from the same week (PR #24), which had replaced one COMPLETE a week but still scored the board in weeks. Probes CH17 to CH21.

## MCP: names, photos, People numbers and mission wording (2026-11-18)

Jason wanted Grok to show each man with his photo, what he's working on, and the numbers from his People card, and to check Larry Hagner's low mission numbers.

- **Mission wording leaves the app (Jason).** The `missions` tool sends each mission as he wrote it, with its domain. Until now the connector sent counts only, and the consent page said it couldn't read what missions say. Goal wording still stays in the app. Apps connected earlier must reconnect so the Allow covers this.
- **Last names, city and photo (Jason).** `list_members` sends them. This ends "no full surnames leave the app"; the other tools still name men "Larry H." and `list_members` maps that to the full name.
- **Days, not only missions.** A regular mission has one COMPLETE tick however many days it covers, so Larry's 5-day Bible study counted the same as a one-day note. There is no per-day record for a regular mission (only challenges keep one), so `days` weighs each mission by its planned days instead of inventing completions. Larry, Nov 9-15: 9 of 14 missions (64%), 21 of 27 days (78%). The app's own scores still count missions.
- **People card average fixed on the way.** The card divided six weeks of check-ins by his weeks in the community, so Erik B., two weeks into the Brotherhood after checking in elsewhere, showed 76 a week out of 49. It now divides by the weeks since his first check-in in the window, or his weeks in, whichever is more.

## MCP Daily Living (2026-11-13)

Jason wanted Grok Bot to report Daily Living alongside mission results. It's the first check-in data to leave the app, and his call (2026-11-13).

- **One number per man per week:** his Daily Living score out of 49 and how many of the 7 days he checked in. No daily answers, dates or which pillars.
- **The leaderboard's number,** counted the same way (one point per daily pillar per day, A2 left out, out of 49 regardless of when he joined), so Grok and the app never disagree.
- **A community average** across all counted men, men with no check-ins included, so a quiet week shows.
- **Same scope as mission_results:** community names or `["all"]`, last week by default, staff left out, every call in the audit log. The consent page names it; an app connected before should be reconnected so its Allow covers it.

## MCP mission results (2026-11-12)

Jason wanted to pull how men in different communities did on their missions last week from Grok Bot. His calls:

- **Two numbers per man: goal missions and BRAVE MAN missions** (missions not linked to a goal), plus the overall share. No per-domain breakdown.
- **Counts only.** No goal or mission wording leaves the app; men are named by first name and last initial. The consent page says so, and an app connected before this should be reconnected so its Allow matches what it can see.
- **Staff left out of both tools.** Admin-only logins and platform admins sitting in a community as leaders (which is how admins are added to every community) aren't men in that community. A platform admin who joined as an ordinary member is counted.
- **Counted the same way as the Coaching page,** so the two never disagree: the week of the target date, completed (late included) is done, everything else isn't.

## MCP sign-in with OAuth (2026-11-12)

Grok Bot's connector tried to sign in with OAuth and hit a 404, and Jason wanted it to work the way AiMS HQ does: paste the address, sign in in the app, press Allow. His calls, and the ones made building it:

- **Admins only** (Jason). The hook refuses a token to anyone else, the consent page shows no Allow, and /api/mcp asks again on every request.
- **API keys stay** (Jason), for systems that can't do OAuth.
- **Approved apps only, by where they return.** Registration is open (apps register themselves), so a name proves nothing; the return address does. The list is AiMS HQ's: Claude, ChatGPT and Grok Bot. Grok Bot registers six addresses at once, shared with Cursor, two of them a program on the person's own computer; all six are on or Grok Bot is refused. The consent page warns when the return is local.
- **The app's token can't touch the database.** Supabase's token works directly against the database API, Storage and Realtime as the person, and an admin sees nearly everything, partner survey answers included. AiMS blocks it table by table. Here the token hook gives it the role `mcp_assistant`, which has no privileges anywhere, and a gate in front of the database API refuses that role outright (functions are callable by every role by default, so the empty role alone wasn't enough). /api/mcp checks the token and reads with the service role, the same as for a key. Tested end to end on dev: the same token that lists members through /api/mcp is refused by the database API.
- **Auth settings changed on each project:** OAuth server on (authorization path `/oauth/consent`, dynamic registration on), the token hook on, and authenticator-app enrolment off, so an app's token can't add a second sign-in step to the account. The app doesn't use one.
- **Not done: "require current password".** AiMS turns it on so an app's token can't change the password through Supabase Auth. Here it would break the reset and invite links, which set a password without the old one. What's left: an approved app (Grok, Claude, ChatGPT) holding an admin's token could change that admin's password through Auth. Those apps don't hand the token to the model, and the admin has to have pressed Allow.

## Coaching list: completion by week (2026-11-12)

Jason asked for the Coaching list to show each man's goals with how many of their missions he got done, the same for his other missions, and to put the best at the top. His calls:

- **Last week and the week before, not this week.** The current week is still open, so a Monday number would read as a miss.
- **Sorted by completion over both weeks together, highest first.** A man with no missions in either week goes last, since 0 of 0 isn't 0%.
- **Per goal, plus one line for missions not linked to a goal.** A mission counts in the week of its target date; done means completed (late counts). Missed, rolled over or still planned once the week is over count as not done.
- **Leaders are in the list.** Community leaders and the admins who do the program are listed, marked LEADER, and can be opened and reached out to like anyone. Admin-only accounts still aren't. The viewer sees his own card (marked YOU) but it doesn't open, and he's never in his own Reach out or Call out, or his own Monday email.

## MCP server for outside systems (2026-11-12)

Jason wanted to connect outside systems, starting with Grok Bot, so a prompt there can pull a community's first names and emails to email them. He connects as admin, so the prompt has to say which community. The calls:

- **Inside the app, not a separate server.** `/api/mcp` lives in the Next.js app and reuses its tables, its rules for who's an active member and its audit log. A separate server would need its own copy of the database keys and of those rules.
- **An API key, not the admin login.** A leaked key reads names and emails and nothing else, and one click revokes it. Only its hash is stored. Grok Bot takes a key in the Authorization header; its OAuth sign-in has known failures, so OAuth waits until a system needs it (Claude.ai connectors do).
- **Community is a required input, and the server picks it, never the model.** The model passes the words from the prompt; the server matches them to one community or sends the choices back. A key limited to some communities matches against all of them first, so "basecamp" on a key for "E2E Basecamp" is refused instead of quietly returning the other community's men (caught in the local test, 2026-11-12).
- **Least data.** First name, email and role only, active men only, canceled subscriptions left out. Nothing about goals, check-ins or the survey. No write tools in this first version.
- **Every lookup is logged** (`mcp.list_members`, with the key and the count), so there's a record of every list that left the app.

## Onboarding videos (2026-11-10)

Jason wanted the two videos on the Resources welcome course (a 7½-minute welcome and a 15-minute app tour) at the start of onboarding, with the wizard going on once he marks them complete. He took these calls (2026-11-10):

- **Split them.** The welcome video opens the wizard and the app tour closes it, after the first check-in and right before he lands on Today. Twenty-two minutes before he's typed his name loses men, and a tour of screens he hasn't seen yet doesn't stick.
- **The button unlocks when he's watched it,** at 90% of the video played through. Dragging the slider ahead doesn't count. A video he finished before (in Resources) is unlocked at once. The server trusts the button; the point is to stop the reflex click at 0:05, not to police him.
- **Never trap him.** If Vimeo can't load or breaks, the button unlocks and says he can watch it later in Resources. If the course is unpublished or the lesson has no video, the step skips itself. A missing video must never stop a paid sign-up.
- **Use the Resources course itself, not a copy.** The wizard reads the first two lessons of the course with slug `welcome`, so swapping a video in Admin > Courses changes onboarding with no deploy, and finishing one in the wizard marks it complete in the library.
- **Men already onboarded don't see them.** Migration `20261110000003_onboarding_videos.sql` moves finished men to the new "done" (8) and shifts men partway through by one so each stays on the same screen. It has to run before the code deploys: the new code would read the old "done" (6) as the first check-in.

## Coaching view (2026-11-10)

Jason wanted somewhere in admin to pick a community and see each man's goals for the quarter, his recent missions, and coaching opportunities from mission alignment, execution and goal clarity. Planned from four angles: a group coach before his weekly call, triage-first design, signals the data can actually back, and protecting the men's trust. His calls (2026-11-10):

- **Judge whether a mission fits its goal.** This reverses, for leaders only, the 2026-09-17 rule that the app never judges a man's choice of mission. Jason: "take a stab... if you're not able to do it well over time, I'll let you know and we can change it." The man never sees it: the coach, the mission scorer and every member page stay out of it, the table has no browser policies, and a source guard keeps the module off member routes. The model returns a verdict only (Moves the goal / Loosely related / No clear link), leans to the kinder verdict when unsure, and the page shows a fixed label, not model prose. A No clear link becomes a question for the leader to ask ("How does X get you closer to Y?"), not a verdict to pass on.
- **Admins and leaders,** leaders for their own communities. Same page under `/admin/coaching` and `/leader/coaching`.
- **No domain-balance flag.** "All his missions are in one domain" is a fact, but it sits too close to judging his choices.
- **Wins from day one.** A coach who only reaches out when something's wrong trains the men to dread the call.
- **Everything else is worked out the same way every time** from data the app already keeps, with a fixed sentence and a fixed opening question per flag, so two leaders see the same thing. Thresholds are starting points in `src/lib/coaching/signals.ts`.
- **Members only.** The page lists men with the member role. Leaders aren't coached here, which also keeps out the platform admins who are added to every community as leaders. The viewer and admin-only accounts never appear.
- **Reached out** is logged per man per community with an optional note. Anyone reached out to in the last week drops off Reach out, so two leaders don't double up.
- **The Monday email** goes to each leader and admin once, covering all their communities, rather than one email per community (admins lead every community).
- **What's never read:** coach conversations, the partner survey, partner and kids details. Every open of a man's page is audit-logged.
- **How it stays honest:** the fit check passed six clear-cut cases three times each on the live model before shipping. Harder calls are where it may be wrong; Jason will say if it's misjudging.

## Start from an example (2026-11-12)

Jason: give men prewritten goals and missions, written as excellent goals and missions, to make filling things out easier; the men can edit any they pick; five per domain.

- **Why.** On production 29 of 60 active men had no goal this quarter, and only 10 had a Raise goal: in a fatherhood program, goals about the kids were among the rarest. About a third of Bond goals read "I'm committed to getting better at…", a direction with no finish line.
- **Examples, not a dropdown that writes for him.** Picking one fills the box; he edits it into his own. A [blank] (a name, a number) is selected so he types over it, and nothing saves while one is left, so "[kid's name]" never reaches his week. The server refuses a [blank] too.
- **How they're written.** Missions: one behavior with its specifics, done or not, no day names (he picks days on the row), each 10/10 on the coach score as written. Goals: true at quarter end, with a count or a number. A unit test holds them to that and to the voice rules.
- **The score isn't the point.** Missions scoring 0–4 were done 67% of the time and 8–10 66% (667 finished missions, 39 men). What predicted follow-through was the behavior: time with a named person ("spend", "take": 82–87%) over vague habits ("walk" 41%, "read" 45%). The examples lean that way.
- **Measured.** `mission_created` / `goal_created` analytics carry `example_id`, so the examples men pick, and whether those missions get done, can be told apart. Wording lives in one file for Jason and Larry to edit.
- The older seed list behind `/api/missions/examples` (no screen uses it) is left as it was.
- **Fifteen, five at a time (Jason, 2026-11-13).** Fifteen per domain for variety, five on screen so the list stays short. The order is shuffled each time the list opens, so the first five aren't always the ones men see; SHOW OTHER EXAMPLES steps through the rest. The list floats over the page (Jason: it shouldn't push everything beneath it down), so the mission cards no longer clip what overflows them.

## Delete a mission entered by mistake (2026-11-12)

Jason: "I should be able to delete a mission if I entered it wrong."

- **Any mission he set, in an open week, completed ones too.** A mission marked COMPLETE by mistake, or entered twice, was stuck. The database already allowed the delete; only the page hid it.
- **Always visible, with a confirm.** The × only appeared on mouse hover, which never happens on a phone. Showing it all the time makes a stray tap likelier, so it asks first.
- **Not in a locked week** (DECISIONS "Past mission weeks"), and **not a challenge mission**: that one goes when he leaves the challenge.

## Past mission weeks (2026-11-12)

Jason: let people look back at previous weeks' missions, but not change them after the week locks.

- **Every week back to his first mission.** The back arrow steps one week at a time and stops at the week of his earliest mission. Nothing is gained by cutting history off at a quarter.
- **Locked weeks are view-only, the same layout as last week's catch-up.** Only the missions he set, with their days, status and coach score; no empty slots, nothing to edit, complete, carry or delete. The coach isn't asked to rescore them.
- **Goal missions under the goals they were set against,** even goals since closed, so an old week reads as it was lived rather than under a CLOSED GOALS heading that says he can still complete them.
- **The lock is enforced by the database, not just the page.** Before this, the "self write" policy let a member change any of his missions in any week; only the page kept old weeks out of reach. Showing old weeks made that gap worth closing. The trigger uses the same calendar arithmetic as the page (`getEditWindow`), so the two agree, and it doesn't wait for the nightly job to stamp `weeks.locked_at`.
- **Service role and cascades pass.** The nightly missed-mission job, ITC result handling, deleting a goal and a challenge resync all touch old missions without being the man rewriting his week.

## Partner survey saves every answer (2026-11-10)

The Partner Connection Survey saved nothing until the last button, so a sit-down cut short (dinner, a kid, a dead phone) lost every answer. Jason: save whenever a question is answered, and let him come back to an unfinished survey and finish it. His calls (2026-11-10):

- **Saves as he goes.** A score saves on tap; a note saves after a short pause or when he leaves the box. Each question shows Saved, Saving or Not saved. Saves go one at a time in order, so an older save can't overwrite a newer one.
- **One survey in progress at a time.** Starting a survey while one is open reopens it. The database enforces it (`partner_surveys_one_draft_per_user`).
- **An unfinished survey counts nowhere** (history, delta, dashboard card, `/me`, the coach) until he finishes it. A source guard fails any read of `partner_surveys` that doesn't say which it wants.
- **Dated the day he finishes**, not the day he started.
- **He can discard it** from the survey page.
- **Finishing still needs a score and a note for every question,** checked on the server against what's saved, not what the page holds.
- **The column defaults to finished.** `completed_at` defaults to `now()`, so the code before this change still writes finished surveys; only the draft path inserts `null`. The migration is safe to run before the deploy.

## Unsaved missions stop him at the door (2026-11-16)

Scott Zemens typed missions, tapped away and went to another page; when he came back they were gone. None had saved: one was an example with [kid's name] still in it, the others had no day picked (new missions start with none since 2026-11-13). Each box said why in one small red line, which he took as the coach grading the mission, and the text lived only on his phone.

- **A popup when he leaves, not a draft kept for later (Jason).** Leaving the page with an unsaved mission stops him with the list: each mission, its domain, and "Not saved:" plus the reason, with "Go back and fix them" first and "Leave without saving" second. Jason wanted it impossible to miss.
- **Every link on the page is checked**, by one listener on the document, rather than each nav component knowing about missions. Closing the tab can only get the browser's own prompt.
- **A mission that's ready doesn't stop him.** Tapping a link blurs the box first, which starts the save; only missions that can't save, or that the server refused, are listed.

## Mission days: none picked for him (2026-11-13)

Taylor Gustafson set "No fast food" for all seven days and saw them all lit, which he took as already done. In the database nothing was done; a lit day on a regular mission meant "picked", while on his burpee challenge row on the same page a lit day meant "done".

- **Picked days are solid blue (Jason, same day).** They were briefly outlined so that solid would mean "done" only, as on a challenge row. Jason preferred solid blue for picked days. With no day preset, a lit day is always one he tapped himself, which removes what misled Taylor.
- **No day is picked for him (Jason).** A new mission used to start with one day preset (today or the next day), easy to save without noticing. Now he taps every day himself, and saving without one says "Tap the day or days you'll do it." The server already refused a mission with no day.

## People cards show goals and quarter missions (2026-11-13)

Jason wanted each card on Community → People to show the goals a man is working on, his mission completion for the quarter, and his completion on missions tied to a goal, without the cards getting big. Three calls:

- **Everyone in the community sees goal wording on the card (Jason, 2026-11-13).** This reverses, for this card only, the 2026-08-26 rule that community-mates see domain tags but not goal text. The database rule is unchanged: members still can't read each other's goals directly; the People directory reads them with the service client and sends only this quarter's active goal wording. The leaderboard and digests still don't show goal text. The old card already put the wording in a hover tooltip, so it was reaching the browser anyway.
- **MISSIONS moves from the last 6 weeks to the quarter, and ON GOALS sits beside it,** rather than adding two more numbers next to the 6-week one (Jason picked this to keep the card short). The badge and the sort use the quarter number. DAILY and STREAK stay on the 6-week window.
- **One line per goal, tap for the rest.** Two goals at full length would double the card's height.

## Next week's missions, any day (2026-11-03)

Members could only reach next week on `/missions` on a Sunday, so a man who wanted to set next week's missions midweek couldn't. Jason: let them set missions for next week as well. The forward arrow now opens next week every day.

- **One week ahead, no further.** Two weeks out would mean planning against goals and challenges that may have changed by then.
- **Nothing else changes.** The caps (two per domain, five goal missions) count per week as before, and → NEXT WEEK already wrote into next week on any day.

## Challenges board: a running total, no squares (2026-11-01)

On the burpee challenge's first day, members (Tim Cox among them) tried to tick the day on the Challenges board: the empty week squares looked like checkboxes. Jason: the board should just show a running total against the total possible days. So each row is now the man's days done out of every day in the challenge ("1 OF 61 DAYS"), and the squares are gone.

- **The total is the challenge's, not his.** Every row shows the same number of days, so a man who joined late shows fewer done out of the same total rather than a flattering smaller one. Ranking is unchanged: days ticked, then name.
- **Kept:** green while he's ticked every day so far, and the ★ at the end for a man who hit every week's target. Neither looks like something to tap.
- **The note under the board links to Missions**, so a man who comes to the board to tick a day is sent to the right place.

## Which community the Community page shows (2026-10-27)

Platform admins are active in every community, and a few members are in two. The Community page and its leaderboard took whichever membership came back first, which isn't stable. Jason saw 11am CST Braveman's leaderboard and read it as the Business Owner Brotherhood with strangers in it. The fix reuses the leader pages' community dropdown (`?c=`). The default is the community he joined first, because that's his own community rather than one the admin trigger added him to later (Jason: Business Owner Brotherhood, 2026-08-04; the trigger added the rest on 2026-08-24). Ties go by name, so the default doesn't change between visits. The People tab already lists all his communities together and is unchanged.

## Coach Larry: his name first, brother and man sparingly, "work" not "the business" (2026-10-27)

On the first day live Larry opened Jason's "I'm struggling man" with "Hey brother… Is this home, the business, or just everything piling up at once?", then said "man" in each of the next two replies. Jason's calls:

- **Use his first name in the first reply.** After that, "brother", "man" or "my man" only now and then.
- **Say "work", not "the business".** Not every member runs one. Shift to "the business" only once he talks about his business himself, even if his profile says business owner.

Both were already prompt rules or easy to add as one ("at most once per reply, and plenty of replies without any"), and the model ignored them: with "Business owner" on file it said "the business" in 4 of 6 first replies even with the new rule in the voice guide. So the server decides, from the conversation so far, and puts it in one short "How to talk to him this turn" section at the end of the system prompt (`src/lib/coach/address.ts`): his name on the first reply; no name, "brother" or "man" while any of the last three replies used one; and "work, not business" until he has mentioned a business. Same pattern as the two-model split: structure the server owns, not a rule the model has to remember. The voice guide's examples of "brother" and "man" were also removed, since the model copies its examples.

Two more from the same sampling, same day:

- **"I hear you"** is on the never list, but 10 of 16 first replies to "I'm struggling man" opened with it, and no later reply did. The first-reply instruction now says not to (0 of 16 after).
- **An invented scene from Larry's marriage:** 1 reply in 64 said "Jess would bring me something and I'd be three steps into a fix", the exact pattern the story rules ban. Rather than add a rule, the existing one now says what to do instead: "I did this too" is always true, so say it in about those words and stop. After: 0 in 64, with two "I did this for years myself" lines. One in 64 is too rare for that to prove much; the comparison runs keep flagging Larry's family names to watch it.

## Coach Larry speaks as Larry (2026-10-27)

Jason analysed 12 of Larry Hagner's recorded coaching sessions (the "Larry Coaching Style Analysis") and wants the Coach Larry chat to sound and behave as much like Larry as possible. Until now the chat was a generic "BRAVE MAN coach" whose voice rules banned most of what Larry actually does: specific praise, "tell me more about that", "that sounds frustrating", naming his tools, telling his own stories, "Does that land for you?". Jason's calls:

- **It speaks as Larry,** in the first person, with his stories. Larry has agreed.
- **Only the stories and facts written in `docs/larry-playbook.md`.** A coach that tells personal stories will invent new ones unless it's held to a fixed set, and an invented story about Larry's family is worse than none. Client names from the sessions are left out.
- **It's honest about being an AI** when a member asks. The voice is Larry's, the claim to be a person isn't made.
- **Only the chat.** The weekly recap, the ITC tool (which speaks as Kegan) and mission scoring keep `docs/coach-voice-and-tone.md`. Larry's voice gets its own guide, so loosening the shared rules for Larry changes nothing elsewhere.
- **No slang at all,** even though Larry uses "freaking" and "dang" in person, and even if the member curses.
- **Lots of questions.** Good coaching practice is mostly questions: facts before advice, let him find the answer, most replies end with a question. It's capped at one or two related questions a reply, because it's a text conversation.
- **Kept from the old rules:** the AI-tell bans (em-dashes, "delve", "I hear you"), no therapy-speak Larry doesn't use, no "read" as a noun, short enough for a phone, no talk of scores.
- **"The Move" (OTFW spine) replaced by Larry's own flow** and his Cube, which covers the same ground in his words.
- **Judged side by side.** `scripts/coach-larry-compare.ts` runs the same situations through the old and new prompt for Jason to compare, as with the deterministic ITC feedback in August, before the wording is locked further.
