-- Hosting costs: what the whole app spent on Anthropic tokens each month
-- (every key in the organization), so /admin/costs can show the app's total
-- beside each community's part of it. DECISIONS.md "Monthly hosting cost page".
--
-- Adds columns only; the live code doesn't read them until this PR deploys.

alter table public.community_hosting_costs
  add column if not exists app_token_cents numeric(16,6),
  add column if not exists app_token_by_model jsonb not null default '{}';
