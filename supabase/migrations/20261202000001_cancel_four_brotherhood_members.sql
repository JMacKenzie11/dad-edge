-- Four Business Owner Brotherhood members whose payments have stopped
-- (Jason, 2026-12-02). Their accounts were added by hand, so Stripe's
-- cancellations never reached the app:
--   Cory Thorne  - Brotherhood subscription ended Nov 30, 2026
--   Dan Evans    - Boardroom Mastermind ended Oct 16, 2026
--   Jeff Martin  - Alliance + Braveman, cancelled, ends Dec 3, 2026
--   Cory Yates   - nothing live in Stripe since 2024
--
-- Same as an admin setting "Canceled" on each user page
-- (setSubscriptionStatus in src/app/(admin)/admin/users/actions.ts):
-- the account is canceled by hand, and his memberships go inactive
-- and stay visible for 30 days. Each of them is in the Brotherhood only.
-- Matches on id and on still being comped, so a rerun or a change made
-- in the admin panel since is left alone.

with targets(id) as (
  values
    ('351d4af9-a307-4e43-b3bf-00dcbeb926aa'::uuid), -- Cory Thorne
    ('2e50c363-cbd0-429f-ad18-e0d61af2f1de'::uuid), -- Dan Evans
    ('4b332ed9-f31c-4f0a-a78d-54ff520e6048'::uuid), -- Jeff Martin
    ('c1446fd6-22c0-431a-b086-9a4e0241d120'::uuid)  -- Cory Yates
),
canceled as (
  update public.users u
     set subscription_status = 'canceled',
         subscription_source = 'manual',
         canceled_at = now()
    from targets t
   where u.id = t.id
     and u.subscription_status = 'comped'
  returning u.id
)
update public.memberships m
   set status = 'inactive',
       deactivated_at = now(),
       canceled_visible_until = now() + interval '30 days'
  from canceled c
 where m.user_id = c.id
   and m.status = 'active';
