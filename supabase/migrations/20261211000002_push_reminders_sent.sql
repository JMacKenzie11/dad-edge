-- Morning reminder pushes: one row per member per local day a reminder went
-- out. The job inserts the row before it sends, and the primary key turns a
-- second run in the same hour (a cron retry, an admin's manual run) into a
-- no-op, so nobody gets the same reminder twice.
--
-- Server only: RLS on and no policies, so members, leaders and admins can't
-- read or write it through the API. The service role (the job) bypasses RLS.
-- What was sent and how it went is in push_log.
--
-- Adds a table only; the live code doesn't use it until this PR deploys.
-- DECISIONS.md "Morning reminder pushes".

create table if not exists public.push_reminders_sent (
  user_id    uuid not null references public.users(id) on delete cascade,
  -- The member's local date the reminder is for.
  sent_on    date not null,
  -- 'morning' today: the 8 AM reminder. Room for another slot later.
  slot       text not null default 'morning' check (slot in ('morning')),
  created_at timestamptz not null default now(),
  primary key (user_id, sent_on, slot)
);

alter table public.push_reminders_sent enable row level security;
