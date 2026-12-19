-- Hosting costs: remember every Anthropic key id a month's tokens came from.
-- When a community's key is rotated mid-month, the job keeps asking for the
-- old key's spend as well as the new one's, so the month's total doesn't drop
-- to what the new key alone has spent. DECISIONS.md "Monthly hosting cost page".
--
-- Adds a column only; the live code doesn't use it until this PR deploys.

alter table public.community_hosting_costs
  add column if not exists token_key_ids text[] not null default '{}';
