/**
 * Writes a migration that links members an admin added by hand to the
 * Stripe subscriptions they already pay (Jason, 2026-12-02; DECISIONS.md
 * "Stripe billing: linking existing members").
 *
 * The webhook links a subscription the next time Stripe sends anything
 * about it. This does today's members in one go, so a cancellation that
 * lands before their next invoice still switches them off.
 *
 * Reads only: the database named by NEXT_PUBLIC_SUPABASE_URL and Stripe
 * (STRIPE_READONLY_KEY, else STRIPE_SECRET_KEY). Writes nothing but the
 * migration file, which reaches a database through `npm run db:migrate`
 * like any other. Needs community_billing_products in place first.
 *
 *   npx tsx --env-file=.env.prod.local scripts/billing/link-existing.ts \
 *     supabase/migrations/<timestamp>_link_existing_stripe_members.sql
 */
import { writeFileSync } from "node:fs";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { isEntryPoint } from "../lib/entry";
import { grantsAccess, snapshot } from "../../src/lib/billing/state";
import { pickMembership, subscriptionProducts, type CountedProduct } from "../../src/lib/billing/link";

const q = (v: string | null) => (v === null ? "null" : `'${v.replace(/'/g, "''")}'`);

async function main() {
  const out = process.argv[2];
  if (!out?.endsWith(".sql")) throw new Error("Pass the migration file to write, ending in .sql.");
  const key = process.env.STRIPE_READONLY_KEY ?? process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("No Stripe key: set STRIPE_READONLY_KEY.");
  const stripe = new Stripe(key);
  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });

  const { data: listed, error: listErr } = await svc.from("community_billing_products").select("community_id, stripe_product_id");
  if (listErr) throw new Error(`community_billing_products: ${listErr.message} (apply its migration first)`);
  const { data: signup } = await svc.from("communities").select("id, name, stripe_product_id");
  const counted: CountedProduct[] = [
    ...(listed ?? []),
    ...(signup ?? []).filter((c) => c.stripe_product_id).map((c) => ({ community_id: c.id, stripe_product_id: c.stripe_product_id! })),
  ];
  const countedIds = new Set(counted.map((c) => c.stripe_product_id));
  const communityName = new Map((signup ?? []).map((c) => [c.id, c.name as string]));

  const { data: users } = await svc.from("users").select("id, email, first_name, last_name, stripe_customer_id");
  const byEmail = new Map((users ?? []).map((u) => [u.email.toLowerCase(), u]));
  const { data: memberships } = await svc.from("memberships").select("id, user_id, community_id, status");
  const { data: billing } = await svc.from("membership_billing").select("membership_id, stripe_subscription_id");
  const billed = new Set((billing ?? []).map((b) => b.membership_id as string));
  const knownSubs = new Set((billing ?? []).map((b) => b.stripe_subscription_id as string));

  const rows: string[] = [];
  const customers: string[] = [];
  const report: string[] = [];
  for (const status of ["active", "trialing", "past_due"] as const) {
    for await (const sub of stripe.subscriptions.list({ status, limit: 100, expand: ["data.customer"] })) {
      if (!grantsAccess(sub.status) || knownSubs.has(sub.id)) continue;
      const products = subscriptionProducts(sub as never);
      if (!products.some((p) => countedIds.has(p))) continue;
      const customer = sub.customer as Stripe.Customer | Stripe.DeletedCustomer;
      const email = "email" in customer ? (customer.email ?? "").toLowerCase() : "";
      const user = byEmail.get(email);
      if (!user) continue;
      const pick = pickMembership(products, counted, (memberships ?? []).filter((m) => m.user_id === user.id), billed);
      if (!pick) continue;
      billed.add(pick.id);
      const snap = snapshot(sub as never);
      rows.push(
        `  (${q(pick.id)}, ${q(user.id)}, ${q(pick.community_id)}, ${q(customer.id)}, ${q(snap.stripe_subscription_id)}, ` +
          `${q(snap.status)}, ${snap.cancel_at_period_end}, ${q(snap.current_period_end)}) -- ${user.first_name} ${user.last_name}`,
      );
      if (!user.stripe_customer_id) customers.push(`  (${q(user.id)}, ${q(customer.id)})`);
      report.push(
        `${communityName.get(pick.community_id)}: ${user.first_name} ${user.last_name} (${snap.status}${snap.cancel_at_period_end ? `, ends ${snap.current_period_end?.slice(0, 10)}` : ""})`,
      );
    }
  }
  if (!rows.length) {
    console.log("Nothing to link.");
    return;
  }

  const sql = `-- Links ${rows.length} members an admin added by hand to the Stripe
-- subscription they already pay, written by scripts/billing/link-existing.ts
-- on ${new Date().toISOString().slice(0, 10)}. From here the Stripe webhook runs each of these
-- memberships: when the subscription ends, the membership ends.
-- Skips any row linked since (by membership or by subscription).

insert into public.membership_billing
  (membership_id, user_id, community_id, stripe_customer_id, stripe_subscription_id, status, cancel_at_period_end, current_period_end)
select v.membership_id::uuid, v.user_id::uuid, v.community_id::uuid, v.customer, v.subscription, v.status, v.cape, v.period_end::timestamptz
  from (values
${rows.map((r, i) => (i < rows.length - 1 ? r.replace(/\) --/, "), --") : r)).join("\n")}
  ) as v(membership_id, user_id, community_id, customer, subscription, status, cape, period_end)
  join public.memberships m on m.id = v.membership_id::uuid and m.status = 'active'
on conflict do nothing;
${
  customers.length
    ? `
-- Their Stripe customer, for Manage billing, where the account has none.
update public.users u
   set stripe_customer_id = v.customer
  from (values
${customers.join(",\n")}
  ) as v(user_id, customer)
 where u.id = v.user_id::uuid
   and u.stripe_customer_id is null
   and not exists (select 1 from public.users o where o.stripe_customer_id = v.customer);
`
    : ""
}`;
  writeFileSync(out, sql);
  console.log(`Wrote ${out}: ${rows.length} to link.\n${report.sort().join("\n")}`);
}

if (isEntryPoint(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
