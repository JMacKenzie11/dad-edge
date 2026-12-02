-- Links 19 members an admin added by hand to the Stripe
-- subscription they already pay, written by scripts/billing/link-existing.ts
-- on 2026-12-02. From here the Stripe webhook runs each of these
-- memberships: when the subscription ends, the membership ends.
-- Skips any row linked since (by membership or by subscription).

insert into public.membership_billing
  (membership_id, user_id, community_id, stripe_customer_id, stripe_subscription_id, status, cancel_at_period_end, current_period_end)
select v.membership_id::uuid, v.user_id::uuid, v.community_id::uuid, v.customer, v.subscription, v.status, v.cape, v.period_end::timestamptz
  from (values
  ('508827c5-9deb-463f-90be-95114cb5db83', 'b8fc9579-092c-4457-9215-26dcdb2699d8', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_VOttLs24gJnnQ1', 'sub_1UO65KIcrX5cVAJxYR7c3R0m', 'active', false, '2026-12-08T01:25:22.000Z'), -- Orlando Guitian
  ('e62ba934-ca0b-41af-8132-78c10fe73a26', 'd88f6f13-92c0-4d40-b57d-26e3695bf85f', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_Ul110qOJZIeO6d', 'sub_1TlUzIIcrX5cVAJx8Hk4OTY8', 'active', false, '2026-12-23T14:07:38.000Z'), -- Jeremy Stroiman
  ('40fbadf6-5112-426a-9f02-b39d09d6f48b', 'dc0c1485-d904-4740-9d88-1413fd6d52f4', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_KH8EnsHXzooOHc', 'sub_1Te6vEIcrX5cVAJxpC0Ejmuq', 'active', false, '2026-12-03T05:00:00.000Z'), -- Eric Franco
  ('74ab4f5c-6d2a-4d67-b342-a105bd0849a4', '70e76c6b-27f7-49dd-8fce-636f70fffa6d', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_UQtvdADKBjtvt2', 'sub_1TS27TIcrX5cVAJxr4FfEhrm', 'active', false, '2026-12-30T21:27:37.000Z'), -- Blake    Lyles
  ('7ac33d4e-73d1-4ce8-a228-ca441184a4b9', '01691e76-c969-4e2a-8e74-92b5cfe7f5b7', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_UGGcd4v7W3l1YJ', 'sub_1THk5JIcrX5cVAJxXtYFIAaj', 'active', false, '2026-12-28T12:10:50.000Z'), -- Slade Rosenthal
  ('20b663f8-a210-47ae-a903-43181b799232', '55f96d82-5a3d-4c65-baa2-31cd50aec3f7', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_UFdncqGOa4szrb', 'sub_1TH8VdIcrX5cVAJxGKXDO7L6', 'active', false, '2026-12-26T20:03:30.000Z'), -- Jeremy   Tassert
  ('7874d355-b2fe-4546-bfef-52733f3f8f2a', '45fe5614-e019-4627-9277-088b5a8593c9', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_Tk2sSXD115yY2E', 'sub_1SmYmyIcrX5cVAJxqpuXSAys', 'active', false, '2026-12-03T11:51:04.000Z'), -- JT Edgren
  ('af930a7c-a63a-4989-87bd-00f1480b7a3d', '4f6944e4-1372-493b-80c8-5f15c0045f1f', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_Tawjn6q3Nv5pAG', 'sub_1ShC3xIcrX5cVAJxqT7Z6Vi3', 'active', true, '2026-12-16T16:34:25.000Z'), -- Parker Bowden
  ('6bc6361a-28f3-4cf1-b9c6-70985d8915b4', '2302a384-85c8-4394-a7de-1f743d5d5a11', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_T5dB4ZxQbllqZi', 'sub_1S9Rv5IcrX5cVAJxKkIKYWLq', 'active', false, '2026-12-15T14:37:47.000Z'), -- Patrick Grabe
  ('848c1623-b05e-4b1a-937e-96aece972795', '92b8f3ae-0252-4b89-b41b-2a1ecc82cc20', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_SrOUFvaeUA3BvR', 'sub_1RvfhMIcrX5cVAJxSLQyHwuX', 'active', false, '2026-12-08T14:30:40.000Z'), -- Jeremy Cross
  ('45264d8e-c9a4-45a3-950c-ecb67bbace47', 'ac3655d5-103d-49a6-9515-a7c982fc667a', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_ShkFhNRVCrvTtK', 'sub_1RmKlMIcrX5cVAJxs5gOmbt4', 'active', false, '2027-07-18T20:20:12.000Z'), -- John Young
  ('34fbeec3-c4eb-48e5-b6af-d93588873161', 'fe23eec6-76ef-4408-b338-af91c00ca501', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_D25e7Vss4jCdV0', 'sub_1RbSBIIcrX5cVAJxOJTmRBxo', 'active', false, '2026-12-05T13:48:48.000Z'), -- Tim Cox
  ('e06c1ecd-9832-464b-aadc-d8ef63d1d808', '5ef62136-9780-40b0-8968-66954d324cb0', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_RYtLh9612Vf4Gp', 'sub_1QflYlIcrX5cVAJxJW8Gugq8', 'active', false, '2026-12-10T16:59:47.000Z'), -- Zack Anibas
  ('8c5adebd-378d-417e-99a3-e7158019fb60', '0bf7b6e5-c7ac-4622-8753-2f2faeb36ee6', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_RKDwGxPYZGAY2U', 'sub_1QRZUwIcrX5cVAJxSb4frrer', 'active', false, '2026-12-02T13:17:10.000Z'), -- Chris Tanca
  ('d940177e-8534-4b66-84fa-19c126b212b9', 'c2cc428d-eecb-4f1c-98d2-06cd781e090d', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_Pdo59rTQnS0gOi', 'sub_1OoWTcIcrX5cVAJxbO2xviyT', 'active', false, '2026-12-27T19:38:08.000Z'), -- Steve Watson
  ('ec6f8dc9-2c2f-4e78-9cd1-29c609d4d8ae', 'b7200ac7-1f82-4cb9-b8aa-82618bd3e2d2', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_OaeZwFnyIiLNl6', 'sub_1NnTGHIcrX5cVAJxVTFFlulo', 'active', false, '2026-12-06T21:27:45.000Z'), -- Scott Zemens
  ('04960d0c-9dac-4e48-893d-ea654a66e1fb', '6f2e207a-e44b-4a46-9d51-b07c59d9c7b7', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_OY7aPq7mbhZEEf', 'sub_1Nl1LgIcrX5cVAJxpJUpuP8B', 'active', false, '2026-12-30T03:15:12.000Z'), -- Erik Bosi
  ('2a33c7d6-d2b7-4683-abe8-2a413362061b', '2cb941dd-bf1b-494e-89e4-c7f8aed043f0', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_JGa6RAh2yHOaQD', 'sub_JSb5wDPyJzAQvZ', 'active', false, '2026-12-10T20:39:38.000Z'), -- Kyle Shiflett
  ('294fe417-2dc8-4049-9101-8c51d48fd8ba', '205424ac-87a7-405d-9f17-3025acd7b23a', '1cd0dfa9-5fe9-44c0-9c9f-2bcb485e992e', 'cus_HmvQ2GKVE6ymfF', 'sub_HmvR49NDgSghiV', 'active', false, '2026-12-07T02:45:20.000Z') -- Kenyon Zitka
  ) as v(membership_id, user_id, community_id, customer, subscription, status, cape, period_end)
  join public.memberships m on m.id = v.membership_id::uuid and m.status = 'active'
on conflict do nothing;

-- Their Stripe customer, for Manage billing, where the account has none.
update public.users u
   set stripe_customer_id = v.customer
  from (values
  ('b8fc9579-092c-4457-9215-26dcdb2699d8', 'cus_VOttLs24gJnnQ1'),
  ('d88f6f13-92c0-4d40-b57d-26e3695bf85f', 'cus_Ul110qOJZIeO6d'),
  ('dc0c1485-d904-4740-9d88-1413fd6d52f4', 'cus_KH8EnsHXzooOHc'),
  ('70e76c6b-27f7-49dd-8fce-636f70fffa6d', 'cus_UQtvdADKBjtvt2'),
  ('01691e76-c969-4e2a-8e74-92b5cfe7f5b7', 'cus_UGGcd4v7W3l1YJ'),
  ('55f96d82-5a3d-4c65-baa2-31cd50aec3f7', 'cus_UFdncqGOa4szrb'),
  ('45fe5614-e019-4627-9277-088b5a8593c9', 'cus_Tk2sSXD115yY2E'),
  ('4f6944e4-1372-493b-80c8-5f15c0045f1f', 'cus_Tawjn6q3Nv5pAG'),
  ('2302a384-85c8-4394-a7de-1f743d5d5a11', 'cus_T5dB4ZxQbllqZi'),
  ('92b8f3ae-0252-4b89-b41b-2a1ecc82cc20', 'cus_SrOUFvaeUA3BvR'),
  ('ac3655d5-103d-49a6-9515-a7c982fc667a', 'cus_ShkFhNRVCrvTtK'),
  ('fe23eec6-76ef-4408-b338-af91c00ca501', 'cus_D25e7Vss4jCdV0'),
  ('5ef62136-9780-40b0-8968-66954d324cb0', 'cus_RYtLh9612Vf4Gp'),
  ('0bf7b6e5-c7ac-4622-8753-2f2faeb36ee6', 'cus_RKDwGxPYZGAY2U'),
  ('c2cc428d-eecb-4f1c-98d2-06cd781e090d', 'cus_Pdo59rTQnS0gOi'),
  ('b7200ac7-1f82-4cb9-b8aa-82618bd3e2d2', 'cus_OaeZwFnyIiLNl6'),
  ('6f2e207a-e44b-4a46-9d51-b07c59d9c7b7', 'cus_OY7aPq7mbhZEEf'),
  ('2cb941dd-bf1b-494e-89e4-c7f8aed043f0', 'cus_JGa6RAh2yHOaQD'),
  ('205424ac-87a7-405d-9f17-3025acd7b23a', 'cus_HmvQ2GKVE6ymfF')
  ) as v(user_id, customer)
 where u.id = v.user_id::uuid
   and u.stripe_customer_id is null
   and not exists (select 1 from public.users o where o.stripe_customer_id = v.customer);
