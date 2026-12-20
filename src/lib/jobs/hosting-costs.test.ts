import { afterEach, describe, expect, it, vi } from "vitest";
import { liveSources, VERCEL_TEAM_ID } from "./hosting-costs";

type Seen = { url: URL; headers: Headers };
let seen: Seen[] = [];

/** Answers like the real APIs, shapes taken from their docs. */
function stubApis(opts: { costPages?: unknown[][]; keys?: { id: string; partial_key_hint: string }[]; vercelBody?: string; vercelStatus?: number } = {}) {
  seen = [];
  const costPages = opts.costPages ?? [[{ starting_at: "x", ending_at: "y", group: { model: "claude-opus-5-5" }, cost: { currency: "USD", amount: "412.500000", list_amount: "500", requests: null } }]];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
    seen.push({ url, headers });
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.hostname === "api.vercel.com") {
      return new Response(opts.vercelBody ?? "", { status: opts.vercelStatus ?? 200, headers: { "content-type": "application/jsonl" } });
    }
    if (url.pathname === "/v1/organizations/api_keys") {
      const data = (opts.keys ?? [
        { id: "apikey_other", partial_key_hint: "sk-ant-api03-ZZZ...zzzz" },
        { id: "apikey_tribe", partial_key_hint: "sk-ant-api03-R2D...igAA" },
      ]).map((k) => ({ ...k, type: "api_key", name: k.id, status: "active", key_type: "user", scope: { type: "workspace", workspace_id: "wrkspc_1" } }));
      return json({ data, has_more: false, first_id: data[0]?.id ?? null, last_id: data.at(-1)?.id ?? null });
    }
    if (url.pathname === "/v1/organizations/analytics/cost") {
      const i = Number(url.searchParams.get("page") ?? 0);
      const last = i >= costPages.length - 1;
      return json({ data: costPages[i], has_more: !last, next_page: last ? null : String(i + 1), data_refreshed_at: "2026-12-19T04:00:00Z" });
    }
    return json({ type: "error", error: { type: "not_found_error", message: url.pathname } }, 404);
  });
}

afterEach(() => vi.unstubAllGlobals());

const KEY = "sk-ant-api03-R2Dxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx-igAA";
const env = { ANTHROPIC_ADMIN_KEY: "sk-ant-admin01-test", VERCEL_BILLING_TOKEN: "vercel-token" };

describe("liveSources.tokens", () => {
  it("finds the community's key and asks for its cost by model, every page", async () => {
    stubApis({
      costPages: [
        [{ group: { model: "claude-opus-5-5" }, cost: { currency: "USD", amount: "400.000000", list_amount: "0", requests: null }, starting_at: "a", ending_at: "b" }],
        [{ group: { model: "claude-haiku-5-5" }, cost: { currency: "USD", amount: "12.500000", list_amount: "0", requests: null }, starting_at: "a", ending_at: "b" }],
      ],
    });
    const src = liveSources(env);
    const id = await src.keyId(KEY);
    expect(id).toBe("apikey_tribe");
    const got = await src.tokens([id], "2026-12-01T00:00:00Z", "2026-12-20T00:00:00Z");
    expect(got).toEqual({ totalCents: 412.5, byModel: { "claude-opus-5-5": 400, "claude-haiku-5-5": 12.5 }, through: "2026-12-19T04:00:00Z" });

    const cost = seen.filter((s) => s.url.pathname === "/v1/organizations/analytics/cost");
    expect(cost).toHaveLength(2);
    const q = cost[0].url.searchParams;
    expect(q.get("starting_at")).toBe("2026-12-01T00:00:00Z");
    expect(q.get("ending_at")).toBe("2026-12-20T00:00:00Z");
    expect([...q.entries()].filter(([k]) => k.startsWith("api_key_ids")).map(([, v]) => v)).toEqual(["apikey_tribe"]);
    expect([...q.entries()].filter(([k]) => k.startsWith("group_by")).map(([, v]) => v)).toEqual(["model"]);
    expect(cost[0].headers.get("anthropic-beta")).toContain("analytics-usage-cost");
    // The admin key authenticates; the community key itself is never sent.
    const auth = `${cost[0].headers.get("x-api-key") ?? ""} ${cost[0].headers.get("authorization") ?? ""}`;
    expect(auth).toContain("sk-ant-admin01-test");
    expect(seen.every((s) => !`${s.headers.get("x-api-key")} ${s.headers.get("authorization")}`.includes(KEY))).toBe(true);
  });

  it("refuses when no key in the organization matches", async () => {
    stubApis({ keys: [{ id: "apikey_other", partial_key_hint: "sk-ant-api03-ZZZ...zzzz" }] });
    await expect(liveSources(env).keyId(KEY)).rejects.toThrow(/isn't in this Anthropic organization/);
  });

  it("refuses without the admin key", async () => {
    stubApis();
    await expect(liveSources({}).keyId(KEY)).rejects.toThrow(/ANTHROPIC_ADMIN_KEY/);
  });

  it("asks for every key a month has used, so a rotated key's spend still counts", async () => {
    stubApis();
    await liveSources(env).tokens(["apikey_old", "apikey_tribe"], "2026-12-01T00:00:00Z", "2026-12-19T10:00:00Z");
    const q = seen.find((s) => s.url.pathname === "/v1/organizations/analytics/cost")!.url.searchParams;
    expect([...q.entries()].filter(([k]) => k.startsWith("api_key_ids")).map(([, v]) => v)).toEqual(["apikey_old", "apikey_tribe"]);
  });
});

describe("liveSources.tokens for the whole app", () => {
  it("asks for every key in the organization when given no key ids", async () => {
    stubApis();
    const got = await liveSources(env).tokens(null, "2026-12-01T00:00:00Z", "2026-12-19T10:00:00Z");
    expect(got.totalCents).toBe(412.5);
    const q = seen.find((s) => s.url.pathname === "/v1/organizations/analytics/cost")!.url.searchParams;
    expect([...q.keys()].filter((k) => k.startsWith("api_key_ids"))).toEqual([]);
  });
});

describe("liveSources.vercel", () => {
  it("asks for the team's charges over the range with the billing token", async () => {
    stubApis({ vercelBody: `${JSON.stringify({ BilledCost: "20", BillingCurrency: "USD", ServiceName: "Pro Plan" })}\n` });
    const got = await liveSources(env).vercel("2026-12-01T00:00:00Z", "2026-12-20T00:00:00Z");
    expect(got).toEqual({ totalCents: 2000, byService: { "Pro Plan": 2000 } });
    const v = seen.find((s) => s.url.hostname === "api.vercel.com")!;
    expect(v.url.pathname).toBe("/v1/billing/charges");
    expect(v.url.searchParams.get("teamId")).toBe(VERCEL_TEAM_ID);
    expect(v.url.searchParams.get("from")).toBe("2026-12-01T00:00:00Z");
    expect(v.url.searchParams.get("to")).toBe("2026-12-20T00:00:00Z");
    expect(v.headers.get("authorization")).toBe("Bearer vercel-token");
  });

  it("reports Vercel's error", async () => {
    stubApis({ vercelStatus: 403, vercelBody: '{"error":{"code":"forbidden"}}' });
    await expect(liveSources(env).vercel("a", "b")).rejects.toThrow(/Vercel billing 403/);
  });
});
