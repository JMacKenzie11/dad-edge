-- Monthly hosting cost page (/admin/costs). One row per community with its
-- own Anthropic key per month: what its key cost, the whole Vercel bill, the
-- database figure, and the member counts its share comes from. The page
-- works the community's share out from these, so the inputs stay visible.
--
-- A cost that couldn't be fetched is null, not zero. errors says why.
--
-- Server only: RLS on and no policies, so members, leaders and admins can't
-- read or write either table through the API. The daily job and the admin
-- page use the service role, after the page checks for a platform admin.
--
-- Adds tables only; the live code doesn't use them until this PR deploys.
-- DECISIONS.md "Monthly hosting cost page".

create table if not exists public.community_hosting_costs (
  community_id          uuid not null references public.communities(id) on delete cascade,
  -- First day of the UTC month.
  month                 date not null check (extract(day from month) = 1),
  -- US cents, fractions kept. token_cents is the community's own key, in full.
  token_cents           numeric(16, 6),
  token_by_model        jsonb not null default '{}'::jsonb,
  -- Anthropic's "complete up to" time for token_cents.
  tokens_through        timestamptz,
  -- The whole Vercel bill for the month so far; the page applies the share.
  vercel_total_cents    numeric(16, 6),
  vercel_by_service     jsonb not null default '{}'::jsonb,
  -- The database figure for the month; the page applies the share.
  database_total_cents  numeric(16, 6),
  -- Active members of active communities, platform admins left out, each man once.
  community_members     integer not null check (community_members >= 0),
  all_members           integer not null check (all_members >= 0),
  errors                text[] not null default '{}',
  refreshed_at          timestamptz not null default now(),
  primary key (community_id, month)
);

alter table public.community_hosting_costs enable row level security;

-- The database figure, one row. Changed on /admin/costs.
create table if not exists public.hosting_cost_settings (
  id                      boolean primary key default true check (id),
  database_monthly_cents  integer not null default 5000 check (database_monthly_cents >= 0),
  updated_at              timestamptz not null default now(),
  updated_by              uuid references public.users(id) on delete set null
);

insert into public.hosting_cost_settings (id) values (true) on conflict (id) do nothing;

alter table public.hosting_cost_settings enable row level security;
