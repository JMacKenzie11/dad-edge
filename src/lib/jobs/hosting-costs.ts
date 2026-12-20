import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { selectAll } from "@/lib/supabase/select-all";
import { communityKeyEnvName } from "@/lib/model-key";
import { keyMatchesHint, monthStart, monthWindow, parseVercelCharges, sumAnthropicCost } from "@/lib/costs/hosting";
import type { JobResult } from "@/lib/jobs/utils";

/**
 * Daily: refreshes this month and last month on /admin/costs for every
 * active community with its own Anthropic key (ANTHROPIC_API_KEY_<SLUG>).
 * Last month is refreshed too because both providers can still revise it
 * for a day or two. DECISIONS.md "Monthly hosting cost page".
 *
 * - Tokens: Anthropic's cost report for that community's key, found by
 *   matching the key to Anthropic's list of keys (ANTHROPIC_ADMIN_KEY).
 * - The app's tokens: the same report for every key in the organization,
 *   so the page can show what the whole app cost.
 * - Hosting: Vercel's billing charges for the team (VERCEL_BILLING_TOKEN).
 * - Database: the figure on /admin/costs.
 * - Member counts: for a month that's over, the counts already stored stay,
 *   so a man joining in December doesn't change November's share.
 * - Last month is refreshed only if it was already tracked, so the first
 *   run doesn't invent a month from before the key existed.
 * - Every key id a month has used is kept, so rotating the key doesn't drop
 *   the old key's spend from that month.
 *
 * A source that fails keeps the last value it had and records the error.
 */

/** The dad-edge team on Vercel (not a secret: it's in .vercel/project.json). */
export const VERCEL_TEAM_ID = "team_aAgMm4wgTAEbPzxBmy8NWKvC";

export type CostSources = {
  /** The id Anthropic gives this key (matched by its hint). */
  keyId(apiKey: string): Promise<string>;
  /** Cost of these Anthropic keys (null: every key) over [from, to), in cents, by model. */
  tokens(keyIds: string[] | null, from: string, to: string): Promise<{ totalCents: number; byModel: Record<string, number>; through: string | null }>;
  /** The whole Vercel bill over [from, to), in cents, by service. */
  vercel(from: string, to: string): Promise<{ totalCents: number; byService: Record<string, number> }>;
};

type Env = Record<string, string | undefined>;

export function liveSources(env: Env): CostSources {
  let admin: Anthropic | null = null;
  const keyIds = new Map<string, string>();

  function adminClient(): Anthropic {
    const apiKey = env.ANTHROPIC_ADMIN_KEY?.trim();
    if (!apiKey) throw new Error("ANTHROPIC_ADMIN_KEY isn't set");
    // authToken null so a stray ANTHROPIC_AUTH_TOKEN can't take its place.
    // A short timeout: this runs inside the daily cron with other jobs.
    admin ??= new Anthropic({ apiKey, authToken: null, timeout: 30_000, maxRetries: 1 });
    return admin;
  }

  async function keyId(apiKey: string): Promise<string> {
    const known = keyIds.get(apiKey);
    if (known) return known;
    const matches: string[] = [];
    for await (const k of adminClient().beta.organization.apiKeys.list({ limit: 1000 })) {
      if (keyMatchesHint(apiKey, k.partial_key_hint)) matches.push(k.id);
    }
    if (matches.length !== 1) {
      throw new Error(matches.length === 0 ? "the community's key isn't in this Anthropic organization's key list" : "more than one Anthropic key matches the community's key");
    }
    keyIds.set(apiKey, matches[0]);
    return matches[0];
  }

  return {
    keyId,

    async tokens(ids, from, to) {
      let page = await adminClient().beta.organization.analytics.cost.list({
        starting_at: from,
        ending_at: to,
        ...(ids ? { api_key_ids: ids } : {}),
        group_by: ["model"],
        limit: 1000,
      });
      const through = page.data_refreshed_at;
      const items = [...page.data];
      while (page.hasNextPage()) {
        page = await page.getNextPage();
        items.push(...page.data);
      }
      return { ...sumAnthropicCost(items), through };
    },

    async vercel(from, to) {
      const token = env.VERCEL_BILLING_TOKEN?.trim();
      if (!token) throw new Error("VERCEL_BILLING_TOKEN isn't set");
      const url = new URL("https://api.vercel.com/v1/billing/charges");
      url.searchParams.set("teamId", VERCEL_TEAM_ID);
      url.searchParams.set("from", from);
      url.searchParams.set("to", to);
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`Vercel billing ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return parseVercelCharges(await res.text());
    },
  };
}

type Existing = {
  community_id: string;
  month: string;
  token_cents: number | null;
  token_by_model: Record<string, number>;
  token_key_ids: string[];
  app_token_cents: number | null;
  app_token_by_model: Record<string, number>;
  tokens_through: string | null;
  vercel_total_cents: number | null;
  vercel_by_service: Record<string, number>;
  database_total_cents: number | null;
  community_members: number;
  all_members: number;
};

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Active members of active communities, platform admins left out: each man once overall, and per community. */
export async function memberCounts(svc: SupabaseClient): Promise<{ all: number; byCommunity: Map<string, number> }> {
  const { data, error } = await selectAll((lo, hi) =>
    svc
      .from("memberships")
      .select("id, user_id, community_id, communities:community_id!inner(status), users:user_id!inner(is_platform_admin)")
      .eq("status", "active")
      .eq("communities.status", "active")
      .eq("users.is_platform_admin", false)
      .order("id")
      .range(lo, hi),
  );
  if (error) throw new Error(`memberships: ${error.message}`);
  const all = new Set<string>();
  const per = new Map<string, Set<string>>();
  for (const m of data as { user_id: string; community_id: string }[]) {
    all.add(m.user_id);
    if (!per.has(m.community_id)) per.set(m.community_id, new Set());
    per.get(m.community_id)!.add(m.user_id);
  }
  return { all: all.size, byCommunity: new Map([...per].map(([id, s]) => [id, s.size])) };
}

export async function runHostingCosts(
  now: Date,
  opts: { env?: Env; sources?: CostSources; svc?: SupabaseClient } = {},
): Promise<JobResult> {
  const job = "hosting-costs";
  const env = opts.env ?? process.env;
  const sources = opts.sources ?? liveSources(env);
  const svc = opts.svc ?? createSupabaseServiceClient();
  const errors: string[] = [];

  const { data: communities, error: cErr } = await svc.from("communities").select("id, slug").eq("status", "active");
  if (cErr) return { job, ok: false, errors: [`communities: ${cErr.message}`] };
  const keyed = ((communities ?? []) as { id: string; slug: string }[])
    .map((c) => ({ ...c, key: env[communityKeyEnvName(c.slug)]?.trim() }))
    .filter((c): c is { id: string; slug: string; key: string } => !!c.key);
  if (keyed.length === 0) return { job, ok: true, processed: 0, detail: { note: "no community has its own key" } };

  let counts: Awaited<ReturnType<typeof memberCounts>>;
  try {
    counts = await memberCounts(svc);
  } catch (e) {
    return { job, ok: false, errors: [errorText(e)] };
  }

  // If either read fails, stop: writing without them would unfreeze finished
  // months and replace good numbers with nulls.
  const { data: setting, error: sErr } = await svc.from("hosting_cost_settings").select("database_monthly_cents").eq("id", true).maybeSingle();
  if (sErr || !setting) return { job, ok: false, errors: [`hosting_cost_settings: ${sErr?.message ?? "the settings row is missing"}`] };
  const databaseCents = (setting as { database_monthly_cents: number }).database_monthly_cents;

  const thisMonth = monthStart(now);
  const lastMonth = monthStart(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
  const months = [lastMonth, thisMonth];

  const { data: existingRows, error: eErr } = await svc
    .from("community_hosting_costs")
    .select("community_id, month, token_cents, token_by_model, token_key_ids, app_token_cents, app_token_by_model, tokens_through, vercel_total_cents, vercel_by_service, database_total_cents, community_members, all_members")
    .in("community_id", keyed.map((c) => c.id))
    .in("month", months);
  if (eErr) return { job, ok: false, errors: [`community_hosting_costs: ${eErr.message}`] };
  const existing = new Map(((existingRows ?? []) as Existing[]).map((r) => [`${r.community_id}|${r.month}`, r]));

  // Each community's current key id, once per run.
  const currentKeyId = new Map<string, string | Error>();
  for (const c of keyed) {
    try {
      currentKeyId.set(c.id, await sources.keyId(c.key));
    } catch (e) {
      currentKeyId.set(c.id, e instanceof Error ? e : new Error(String(e)));
    }
  }

  let processed = 0;
  for (const month of months) {
    const isPast = month < thisMonth;
    // A month that's over only gets refreshed if it was already being
    // tracked. Otherwise the first run would record last month for a key
    // that may not have existed then, and freeze today's counts onto it.
    const tracked = keyed.filter((c) => !isPast || existing.has(`${c.id}|${month}`));
    if (tracked.length === 0) continue;

    const tokenWindow = monthWindow(month, now, "hour");
    const vercelWindow = monthWindow(month, now, "day");

    // One Vercel bill for everyone; each community's share is applied on the page.
    let vercel: { totalCents: number; byService: Record<string, number> } | null = null;
    let vercelError: string | null = null;
    try {
      vercel = vercelWindow ? await sources.vercel(vercelWindow.from, vercelWindow.to) : { totalCents: 0, byService: {} };
    } catch (e) {
      vercelError = `vercel ${month}: ${errorText(e)}`;
      errors.push(vercelError);
    }

    // Every key in the organization, once: what the whole app spent on tokens.
    let appTokens: { totalCents: number; byModel: Record<string, number> } | null = null;
    let appTokensError: string | null = null;
    try {
      appTokens = tokenWindow ? await sources.tokens(null, tokenWindow.from, tokenWindow.to) : { totalCents: 0, byModel: {} };
    } catch (e) {
      appTokensError = `anthropic (all keys) ${month}: ${errorText(e)}`;
      errors.push(appTokensError);
    }

    for (const c of tracked) {
      const prev = existing.get(`${c.id}|${month}`);
      const rowErrors: string[] = [vercelError, appTokensError].filter((e): e is string => !!e);

      // Every key this month has used: a rotated key's earlier spend still counts.
      const current = currentKeyId.get(c.id);
      const keyIds = [...new Set([...(prev?.token_key_ids ?? []), ...(typeof current === "string" ? [current] : [])])];

      let tokens: { totalCents: number; byModel: Record<string, number>; through: string | null } | null = null;
      try {
        if (current instanceof Error) throw current;
        tokens = tokenWindow ? await sources.tokens(keyIds, tokenWindow.from, tokenWindow.to) : { totalCents: 0, byModel: {}, through: null };
      } catch (e) {
        const msg = `anthropic ${c.slug} ${month}: ${errorText(e)}`;
        rowErrors.push(msg);
        errors.push(msg);
      }

      const keepCounts = isPast && prev;
      const { error } = await svc.from("community_hosting_costs").upsert(
        {
          community_id: c.id,
          month,
          token_cents: tokens ? tokens.totalCents : (prev?.token_cents ?? null),
          token_by_model: tokens ? tokens.byModel : (prev?.token_by_model ?? {}),
          token_key_ids: tokens ? keyIds : (prev?.token_key_ids ?? []),
          app_token_cents: appTokens ? appTokens.totalCents : (prev?.app_token_cents ?? null),
          app_token_by_model: appTokens ? appTokens.byModel : (prev?.app_token_by_model ?? {}),
          tokens_through: tokens ? tokens.through : (prev?.tokens_through ?? null),
          vercel_total_cents: vercel ? vercel.totalCents : (prev?.vercel_total_cents ?? null),
          vercel_by_service: vercel ? vercel.byService : (prev?.vercel_by_service ?? {}),
          database_total_cents: isPast && prev?.database_total_cents != null ? prev.database_total_cents : databaseCents,
          community_members: keepCounts ? prev.community_members : (counts.byCommunity.get(c.id) ?? 0),
          all_members: keepCounts ? prev.all_members : counts.all,
          errors: rowErrors,
          refreshed_at: now.toISOString(),
        },
        { onConflict: "community_id,month" },
      );
      if (error) errors.push(`save ${c.slug} ${month}: ${error.message}`);
      else processed += 1;
    }
  }

  return { job, ok: errors.length === 0, processed, errors };
}
