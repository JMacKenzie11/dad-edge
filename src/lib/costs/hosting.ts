/**
 * Monthly hosting cost for a community with its own Anthropic key
 * (DECISIONS.md "Monthly hosting cost page"). Pure: no network, no database.
 *
 *   tokens   = what the community's own key cost, in full
 *   hosting  = the Vercel bill × share
 *   database = the monthly database figure × share
 *   share    = the community's men ÷ all men, platform admins left out of both
 *
 * Amounts are US cents and may carry fractions; they're rounded only for
 * display.
 */

/** Rounds away float noise (0.1 + 0.2) without losing the cost API's six decimals. */
const clean = (n: number) => Math.round(n * 1e6) / 1e6;

/** First day of the UTC month, as YYYY-MM-01. */
export function monthStart(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function nextMonth(month: string): Date {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1));
}

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");

/**
 * The range to ask a cost API for: [from, to), never past now. Anthropic
 * reports whole hours, so its end is now rounded down to the hour; Vercel
 * reports whole days, so its end is the start of today (UTC). A month that's
 * over runs to the first of the next. Null when the range is still empty
 * (the first hour, or the first day, of a month).
 */
export function monthWindow(month: string, now: Date, unit: "hour" | "day"): { from: string; to: string } | null {
  const start = new Date(`${month}T00:00:00Z`);
  const end = nextMonth(month);
  const cutoff =
    unit === "hour"
      ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours()))
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const to = end < cutoff ? end : cutoff;
  if (to <= start) return null;
  return { from: iso(start), to: iso(to) };
}

/**
 * Vercel's billing charges (FOCUS JSON lines). BilledCost is in dollars and
 * is what the invoice charges: usage, the plan, tax and credits all count.
 */
export function parseVercelCharges(jsonl: string): { totalCents: number; byService: Record<string, number> } {
  const byService: Record<string, number> = {};
  let total = 0;
  for (const raw of jsonl.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const c = JSON.parse(line) as { BilledCost?: string; BillingCurrency?: string; ServiceName?: string };
    if (c.BillingCurrency && c.BillingCurrency !== "USD") throw new Error(`Vercel charge in ${c.BillingCurrency}, expected USD`);
    const cents = Number(c.BilledCost ?? 0) * 100;
    if (!Number.isFinite(cents)) throw new Error(`Vercel charge with an unreadable BilledCost: ${c.BilledCost}`);
    const name = c.ServiceName || "Other";
    byService[name] = clean((byService[name] ?? 0) + cents);
    total += cents;
  }
  return { totalCents: clean(total), byService };
}

/** Anthropic's cost report rows. `amount` is already in cents (a decimal string). */
export function sumAnthropicCost(
  items: { group: { model: string | null }; cost: { amount: string; currency: string } }[],
): { totalCents: number; byModel: Record<string, number> } {
  const byModel: Record<string, number> = {};
  let total = 0;
  for (const it of items) {
    if (it.cost.currency !== "USD") throw new Error(`Anthropic cost in ${it.cost.currency}, expected USD`);
    const cents = Number(it.cost.amount);
    if (!Number.isFinite(cents)) throw new Error(`Anthropic cost with an unreadable amount: ${it.cost.amount}`);
    const name = it.group.model ?? "other";
    byModel[name] = clean((byModel[name] ?? 0) + cents);
    total += cents;
  }
  return { totalCents: clean(total), byModel };
}

export function memberShare(communityMembers: number, allMembers: number): number {
  if (allMembers <= 0) return 0;
  return Math.min(1, communityMembers / allMembers);
}

/**
 * Anthropic lists keys with a hint like "sk-ant-api03-R2D...igAA": the
 * key's first and last characters. That's how the job finds which key in
 * the organization is the community's, so nobody copies IDs around.
 */
export function keyMatchesHint(key: string, hint: string | null): boolean {
  if (!hint) return false;
  const i = hint.indexOf("...");
  if (i <= 0) return false;
  const start = hint.slice(0, i);
  const end = hint.slice(i + 3);
  return end.length > 0 && key.startsWith(start) && key.endsWith(end) && key.length >= start.length + end.length;
}

export type StoredMonth = {
  token_cents: number | null;
  vercel_total_cents: number | null;
  database_total_cents: number | null;
  community_members: number;
  all_members: number;
};

/** The community's lines for one month. A line that couldn't be fetched is null, and so is the total. */
export function communityCosts(r: StoredMonth): {
  share: number;
  tokens: number | null;
  hosting: number | null;
  database: number | null;
  total: number | null;
} {
  const share = memberShare(r.community_members, r.all_members);
  const tokens = r.token_cents == null ? null : clean(Number(r.token_cents));
  const hosting = r.vercel_total_cents == null ? null : clean(Number(r.vercel_total_cents) * share);
  const database = r.database_total_cents == null ? null : clean(Number(r.database_total_cents) * share);
  const total = tokens == null || hosting == null || database == null ? null : clean(tokens + hosting + database);
  return { share, tokens, hosting, database, total };
}

/** The whole app for one month: every Anthropic key, the whole Vercel bill and the whole database. */
export function appCosts(r: { app_token_cents: number | null; vercel_total_cents: number | null; database_total_cents: number | null }): {
  tokens: number | null;
  vercel: number | null;
  database: number | null;
  total: number | null;
} {
  const tokens = r.app_token_cents == null ? null : clean(Number(r.app_token_cents));
  const vercel = r.vercel_total_cents == null ? null : clean(Number(r.vercel_total_cents));
  const database = r.database_total_cents == null ? null : clean(Number(r.database_total_cents));
  const total = tokens == null || vercel == null || database == null ? null : clean(tokens + vercel + database);
  return { tokens, vercel, database, total };
}

/** A community's cost as a percent of the app's, or null when either is missing or the app cost nothing. */
export function percentOf(part: number | null, whole: number | null): number | null {
  if (part == null || whole == null || whole <= 0) return null;
  return (part / whole) * 100;
}
