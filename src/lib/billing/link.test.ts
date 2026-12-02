import { describe, expect, it } from "vitest";
import { keepsOwnStatus, pickMembership, subscriptionProducts } from "./link";

const BRO = "c-brotherhood";
const BRAVE = "c-braveman";
const counted = [
  { community_id: BRO, stripe_product_id: "prod_boardroom" },
  { community_id: BRO, stripe_product_id: "prod_brotherhood" },
  { community_id: BRAVE, stripe_product_id: "prod_braveman" },
];

describe("subscriptionProducts", () => {
  it("reads product ids whether expanded or not, once each", () => {
    const sub = {
      items: { data: [{ price: { product: "prod_a" } }, { price: { product: { id: "prod_b" } } }, { price: { product: "prod_a" } }, { price: null }] },
    };
    expect(subscriptionProducts(sub)).toEqual(["prod_a", "prod_b"]);
  });
});

describe("pickMembership", () => {
  const bro = { id: "m1", community_id: BRO, status: "active" };
  const brave = { id: "m2", community_id: BRAVE, status: "active" };

  it("a Boardroom subscription pays for his Brotherhood membership", () => {
    expect(pickMembership(["prod_boardroom"], counted, [brave, bro], new Set())).toEqual(bro);
  });

  it("a product no community counts links nothing (Alliance + Braveman in the Brotherhood)", () => {
    expect(pickMembership(["prod_alliance_braveman"], counted, [bro], new Set())).toBeNull();
  });

  it("never picks an inactive membership", () => {
    expect(pickMembership(["prod_boardroom"], counted, [{ ...bro, status: "inactive" }], new Set())).toBeNull();
  });

  it("skips a membership another subscription already pays for", () => {
    expect(pickMembership(["prod_brotherhood"], counted, [bro], new Set(["m1"]))).toBeNull();
  });
});

describe("keepsOwnStatus", () => {
  const comped = { subscription_source: "manual", subscription_status: "comped" };

  it("a comped man still in another community keeps comped", () => {
    expect(keepsOwnStatus(comped, true)).toBe(true);
  });

  it("a comped man whose last community Stripe just ended does not", () => {
    expect(keepsOwnStatus(comped, false)).toBe(false);
  });

  it("a Stripe-billed man always follows Stripe", () => {
    expect(keepsOwnStatus({ subscription_source: "stripe", subscription_status: "active" }, true)).toBe(false);
  });
});
