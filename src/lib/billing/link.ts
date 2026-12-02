/**
 * Linking members an admin added by hand to the Stripe subscription
 * they already pay (Jason, 2026-12-02; DECISIONS.md "Stripe billing:
 * linking existing members"). Pure rules, no I/O: the webhook and
 * scripts/billing/link-existing.ts both use them.
 *
 * A community counts its sign-up product (communities.stripe_product_id)
 * plus any listed in community_billing_products, because men in one
 * community pay for different products (the Brotherhood: Business Owner
 * Brotherhood, Boardroom Mastermind, Accelerator...).
 */

export type ProductRef = string | { id: string };

export type SubscriptionWithProducts = {
  items: { data: Array<{ price?: { product?: ProductRef | null } | null }> };
};

/** The Stripe product ids a subscription pays for. */
export function subscriptionProducts(sub: SubscriptionWithProducts): string[] {
  const ids = sub.items.data
    .map((i) => i.price?.product)
    .map((p) => (typeof p === "string" ? p : (p?.id ?? null)))
    .filter((p): p is string => Boolean(p));
  return [...new Set(ids)];
}

export type CountedProduct = { community_id: string; stripe_product_id: string };
export type MembershipRef = { id: string; community_id: string; status: string };

/**
 * Which of his memberships a subscription pays for: an active one, not
 * already tied to a subscription, in a community that counts one of the
 * subscription's products. Null when none fits, and the subscription
 * stays unlinked. An inactive membership is never picked: switching a
 * man back on is the sign-up page's job, not a side effect of an old
 * subscription.
 */
export function pickMembership(
  products: string[],
  counted: CountedProduct[],
  memberships: MembershipRef[],
  alreadyBilled: Set<string>,
): MembershipRef | null {
  const communities = new Set(counted.filter((c) => products.includes(c.stripe_product_id)).map((c) => c.community_id));
  const fits = memberships
    .filter((m) => m.status === "active" && communities.has(m.community_id) && !alreadyBilled.has(m.id))
    .sort((a, b) => a.community_id.localeCompare(b.community_id));
  return fits[0] ?? null;
}

/**
 * A user an admin manages by hand keeps his own status while he's
 * entitled, unless Stripe has just ended his last active membership.
 * Without that exception a comped man whose only community ended would
 * keep full access with no community to belong to.
 */
export function keepsOwnStatus(
  user: { subscription_source: string | null; subscription_status: string },
  hasActiveMembership: boolean,
): boolean {
  return user.subscription_source !== "stripe" && user.subscription_status !== "canceled" && hasActiveMembership;
}
