-- =============================================================================
-- Push notifications: one row per device a member has turned them on for,
-- and a log of sends.
--
-- push_subscriptions
--   A member reads and deletes his own devices and nobody else's (platform
--   admins included). No insert or update policy: rows arrive only through
--   save_push_subscription(), which always saves for the signed-in member.
--   A device still subscribed for someone else (a shared computer where he
--   never signed out) moves to whoever turns notifications on there now.
--
-- push_log
--   One row per send attempt: who, what kind, outcome, status code, when.
--   Never the message text. Written by the server with the service role;
--   readable by platform admins only.
--
-- DECISIONS.md "Installable app and push notifications".
-- =============================================================================

create table if not exists public.push_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  endpoint        text not null unique
                    check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh          text not null check (char_length(p256dh) between 20 and 200),
  auth            text not null check (char_length(auth) between 8 and 100),
  -- "iPhone", "Chrome on Mac": shown in the member's own device list.
  device_label    text check (device_label is null or char_length(device_label) <= 120),
  created_at      timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count   integer not null default 0
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subscriptions_select_own on public.push_subscriptions;
create policy push_subscriptions_select_own
  on public.push_subscriptions for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists push_subscriptions_delete_own on public.push_subscriptions;
create policy push_subscriptions_delete_own
  on public.push_subscriptions for delete
  to authenticated
  using (user_id = auth.uid());

-- Saving goes through this function so it always saves for the caller.
create or replace function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_device_label text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
begin
  if v_me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into public.push_subscriptions as s (user_id, endpoint, p256dh, auth, device_label)
  values (v_me, p_endpoint, p_p256dh, p_auth, nullif(left(btrim(coalesce(p_device_label, '')), 120), ''))
  on conflict (endpoint) do update
     set user_id         = excluded.user_id,
         p256dh          = excluded.p256dh,
         auth            = excluded.auth,
         device_label    = excluded.device_label,
         failure_count   = 0,
         last_success_at = case when s.user_id = excluded.user_id then s.last_success_at else null end
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

create table if not exists public.push_log (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  -- 'test' today; more kinds as notifications are added.
  kind        text not null,
  -- 'requested' (a test was asked for; written before sending, for the rate
  -- limit) | 'sent' | 'gone' (404/410, row deleted) | 'failed' | 'refused'
  -- (not a push service)
  outcome     text not null,
  status_code integer,
  created_at  timestamptz not null default now()
);

-- The test button's rate limit reads the caller's latest 'test' row.
create index if not exists push_log_user_kind_recent_idx
  on public.push_log (user_id, kind, created_at desc);

alter table public.push_log enable row level security;

drop policy if exists push_log_admin_read on public.push_log;
create policy push_log_admin_read
  on public.push_log for select
  to authenticated
  using (public.is_platform_admin());
