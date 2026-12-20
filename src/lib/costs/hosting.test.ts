import { describe, expect, it } from "vitest";
import { appCosts, communityCosts, percentOf, keyMatchesHint, memberShare, monthStart, monthWindow, parseVercelCharges, sumAnthropicCost } from "./hosting";

describe("months", () => {
  it("monthStart is the first of the UTC month", () => {
    expect(monthStart(new Date("2026-12-19T23:30:00Z"))).toBe("2026-12-01");
    expect(monthStart(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01-01");
  });

  it("a past month runs to the first of the next", () => {
    const now = new Date("2026-12-19T10:42:00Z");
    expect(monthWindow("2026-11-01", now, "hour")).toEqual({ from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" });
    expect(monthWindow("2026-11-01", now, "day")).toEqual({ from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" });
  });

  it("the current month never asks past now: the hour for tokens, the day for Vercel", () => {
    const now = new Date("2026-12-19T10:42:00Z");
    expect(monthWindow("2026-12-01", now, "hour")).toEqual({ from: "2026-12-01T00:00:00Z", to: "2026-12-19T10:00:00Z" });
    expect(monthWindow("2026-12-01", now, "day")).toEqual({ from: "2026-12-01T00:00:00Z", to: "2026-12-19T00:00:00Z" });
  });

  it("is empty at the very start of a month", () => {
    expect(monthWindow("2026-12-01", new Date("2026-12-01T00:30:00Z"), "hour")).toBeNull();
    expect(monthWindow("2026-12-01", new Date("2026-12-01T06:15:00Z"), "day")).toBeNull();
    expect(monthWindow("2026-12-01", new Date("2026-12-01T06:15:00Z"), "hour")).toEqual({ from: "2026-12-01T00:00:00Z", to: "2026-12-01T06:00:00Z" });
  });

  it("December rolls into January", () => {
    expect(monthWindow("2026-12-01", new Date("2027-02-01T00:00:00Z"), "day")?.to).toBe("2027-01-01T00:00:00Z");
  });
});

describe("parseVercelCharges", () => {
  const line = (o: Record<string, string>) => JSON.stringify({ BillingCurrency: "USD", ChargeCategory: "Usage", ...o });

  it("adds BilledCost in cents, by service, including purchases, tax and credits", () => {
    const jsonl = [
      line({ BilledCost: "2.5", ServiceName: "Edge Requests" }),
      line({ BilledCost: "1.25", ServiceName: "Edge Requests" }),
      line({ BilledCost: "20", ServiceName: "Pro Plan", ChargeCategory: "Purchase" }),
      line({ BilledCost: "-3", ServiceName: "Credit", ChargeCategory: "Credit" }),
      "",
    ].join("\n");
    expect(parseVercelCharges(jsonl)).toEqual({
      totalCents: 2075,
      byService: { "Edge Requests": 375, "Pro Plan": 2000, Credit: -300 },
    });
  });

  it("an empty body is no charges", () => {
    expect(parseVercelCharges("")).toEqual({ totalCents: 0, byService: {} });
  });

  it("refuses a currency other than USD", () => {
    expect(() => parseVercelCharges(line({ BilledCost: "1", ServiceName: "x", BillingCurrency: "EUR" }))).toThrow(/USD/);
  });
});

describe("sumAnthropicCost", () => {
  it("adds the amounts (already in cents) by model", () => {
    const items = [
      { group: { model: "claude-opus-5-5" }, cost: { amount: "412.500000", currency: "USD" } },
      { group: { model: "claude-haiku-5-5" }, cost: { amount: "10.000000", currency: "USD" } },
      { group: { model: "claude-opus-5-5" }, cost: { amount: "0.500000", currency: "USD" } },
      { group: { model: null }, cost: { amount: "1.000000", currency: "USD" } },
    ];
    expect(sumAnthropicCost(items)).toEqual({
      totalCents: 424,
      byModel: { "claude-opus-5-5": 413, "claude-haiku-5-5": 10, other: 1 },
    });
  });

  it("refuses a currency other than USD", () => {
    expect(() => sumAnthropicCost([{ group: { model: "m" }, cost: { amount: "1", currency: "EUR" } }])).toThrow(/USD/);
  });
});

describe("memberShare", () => {
  it("is the community's men over all men", () => {
    expect(memberShare(30, 120)).toBe(0.25);
  });
  it("is zero with nobody to divide by, and never over one", () => {
    expect(memberShare(0, 0)).toBe(0);
    expect(memberShare(5, 4)).toBe(1);
  });
});

describe("keyMatchesHint", () => {
  const key = "sk-ant-api03-R2Dxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx-igAA";
  it("matches on the hint's start and end", () => {
    expect(keyMatchesHint(key, "sk-ant-api03-R2D...igAA")).toBe(true);
  });
  it("doesn't match another key or a missing hint", () => {
    expect(keyMatchesHint(key, "sk-ant-api03-Q9Z...igAA")).toBe(false);
    expect(keyMatchesHint(key, "sk-ant-api03-R2D...zzzz")).toBe(false);
    expect(keyMatchesHint(key, null)).toBe(false);
    expect(keyMatchesHint(key, "no-dots-here")).toBe(false);
  });
});

describe("communityCosts", () => {
  it("tokens in full; hosting and database by member share", () => {
    expect(
      communityCosts({ token_cents: 1234, vercel_total_cents: 4000, database_total_cents: 5000, community_members: 30, all_members: 120 }),
    ).toEqual({ share: 0.25, tokens: 1234, hosting: 1000, database: 1250, total: 3484 });
  });

  it("leaves out a line that couldn't be fetched rather than counting it as zero", () => {
    expect(
      communityCosts({ token_cents: null, vercel_total_cents: 4000, database_total_cents: 5000, community_members: 30, all_members: 120 }),
    ).toEqual({ share: 0.25, tokens: null, hosting: 1000, database: 1250, total: null });
  });
});

describe("appCosts", () => {
  it("the whole app: every Anthropic key, the whole Vercel bill and the whole database", () => {
    expect(appCosts({ app_token_cents: 9000, vercel_total_cents: 4000, database_total_cents: 5000 })).toEqual({
      tokens: 9000,
      vercel: 4000,
      database: 5000,
      total: 18000,
    });
  });

  it("has no total while a line is missing", () => {
    expect(appCosts({ app_token_cents: null, vercel_total_cents: 4000, database_total_cents: 5000 }).total).toBeNull();
  });
});

describe("percentOf", () => {
  it("is the community's part of the app's total", () => {
    expect(percentOf(3484, 18000)).toBeCloseTo(19.36, 2);
  });

  it("is null when either side is missing or the app cost nothing", () => {
    expect(percentOf(null, 18000)).toBeNull();
    expect(percentOf(100, null)).toBeNull();
    expect(percentOf(0, 0)).toBeNull();
  });
});
