-- =============================================================================
-- Stripe products that pay for a community (Jason, 2026-12-02).
--
-- Men in one community pay for different products: in the Business Owner
-- Brotherhood some pay for "Business Owner Brotherhood", others for the
-- Boardroom Mastermind, Business Owner Mastermind or Accelerator. A
-- community's sign-up product (communities.stripe_product_id) always
-- counts; this table lists the others. The Stripe webhook uses it to link
-- a member an admin added by hand to the subscription he already pays
-- (src/lib/billing/link.ts), so when that subscription ends his
-- membership ends with it.
--
-- Read and written only with the service role: no member or admin
-- policies, nothing granted to signed-in users.
-- =============================================================================

create table if not exists public.community_billing_products (
  community_id      uuid not null references public.communities(id) on delete cascade,
  stripe_product_id text not null,
  -- What it is in Stripe, so the list makes sense without opening Stripe.
  label             text not null,
  created_at        timestamptz not null default now(),
  primary key (community_id, stripe_product_id)
);

create index if not exists community_billing_products_product_idx
  on public.community_billing_products (stripe_product_id);

alter table public.community_billing_products enable row level security;
revoke all on public.community_billing_products from authenticated, anon;

-- The Business Owner Brotherhood. Its sign-up product, Dad Edge Business
-- Owner Brotherhood (prod_TdN63xE6RhK3Po), counts already. Only where the
-- community exists (production), so dev and test databases skip it.
insert into public.community_billing_products (community_id, stripe_product_id, label)
select c.id, p.product, p.label
  from public.communities c
 cross join (values
    ('prod_SmJJvvm6qZLvud', 'Dad Edge Business Owner Brotherhood (earlier product)'),
    ('prod_UQtjArOVeRDtds', 'The Dad Edge Business Owner Mastermind'),
    ('prod_P6O53oLZDcleiw', 'The Dad Edge Boardroom Mastermind'),
    ('prod_LlIR6W0fHpVZ6K', 'The Dad Edge Boardroom Mastermind'),
    ('prod_ShkFTemL6ntkRK', 'The Dad Edge Boardroom Mastermind'),
    ('prod_SOeelLVRI31fMB', 'The Dad Edge Boardroom Mastermind'),
    ('prod_HR8KtnndIHCdtJ', 'The Dad Edge Boardroom Mastermind'),
    ('prod_Fgpud9O6GDV16p', 'The Dad Edge Boardroom Mastermind'),
    ('prod_RvxcIMTu74uBw5', 'The Dad Edge Boardroom Mastermind'),
    ('prod_Ot3ufB3aTHyKRp', 'The Dad Edge Boardroom Mastermind'),
    ('prod_Or3hqXQ3Ng14SO', 'The Dad Edge Boardroom Mastermind'),
    ('prod_I8ZljKJZlfeGiu', 'The Dad Edge Boardroom Mastermind'),
    ('prod_HCWukP1VNxgeGQ', 'The Dad Edge Boardroom Mastermind'),
    ('prod_V0poVBMMtdVd6A', 'The Dad Edge Boardroom (Annual)'),
    ('prod_V0qVYG66s0sE4W', 'The Dad Edge Boardroom - Annual'),
    ('prod_SLb6tGPlX6MiiT', 'Boardroom'),
    ('prod_SLb8qy6QqYsh11', 'Boardroom Accelerator'),
    ('prod_SMeU1WOSFOeB2A', 'THE LEGACY BOARDROOM'),
    ('prod_JOQin6BZXOpdJ6', 'Dad Edge Accelerator Mastermind'),
    ('prod_Feyit8kzsmc5aF', 'The Dad Edge Accelerator Mastermind'),
    ('prod_FijabpVOcRPOg0', 'The Dad Edge Accelerator Mastermind'),
    ('prod_FkvsTM9BvN6e6B', 'The Dad Edge Accelerator Mastermind'),
    ('prod_KE5LqaMO4qiTJ2', 'The Dad Edge Accelerator Mastermind'),
    ('prod_M4254861gSdKS3', 'The Dad Edge Accelerator Mastermind'),
    ('prod_M5QRan10fNBS7F', 'Accelerator Mastermind - Monthly'),
    ('prod_OcTs1js7GlC5g0', 'Accelerator Mastermind Discounted - $400')
 ) as p(product, label)
 where c.id = '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e'
on conflict do nothing;
