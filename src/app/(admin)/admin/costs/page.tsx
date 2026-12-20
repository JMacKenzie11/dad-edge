import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { requirePlatformAdmin } from "@/lib/admin";
import { appCosts, communityCosts, monthStart, percentOf } from "@/lib/costs/hosting";
import { refreshHostingCosts, setDatabaseCost } from "./actions";

export const dynamic = "force-dynamic";

type Row = {
  community_id: string;
  month: string;
  token_cents: number | null;
  token_by_model: Record<string, number>;
  app_token_cents: number | null;
  app_token_by_model: Record<string, number>;
  tokens_through: string | null;
  vercel_total_cents: number | null;
  vercel_by_service: Record<string, number>;
  database_total_cents: number | null;
  community_members: number;
  all_members: number;
  errors: string[];
  refreshed_at: string;
  communities: { name: string } | { name: string }[] | null;
};

const money = (cents: number | null) =>
  cents == null ? "not available" : (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

const monthLabel = (m: string) =>
  new Date(`${m}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago", timeZoneName: "short" })
    : "not yet";

function Breakdown({ title, items, share }: { title: string; items: Record<string, number>; share?: number }) {
  const list = Object.entries(items).sort((a, b) => b[1] - a[1]);
  if (list.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="font-heading text-xs tracking-widest text-[color:var(--color-text-muted)]">{title}</p>
      <ul className="text-xs space-y-0.5">
        {list.map(([name, cents]) => (
          <li key={name} className="flex justify-between gap-4">
            <span>{name}</span>
            <span className="tabular-nums">
              {money(cents)}
              {share != null ? <span className="text-[color:var(--color-text-muted)]"> · share {money(cents * share)}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Monthly hosting cost: the whole app, then each community with its own
 * Anthropic key (DECISIONS.md "Monthly hosting cost page"). A community's
 * tokens are its key in full; hosting and the database are its share of
 * the whole bill.
 */
export default async function CostsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requirePlatformAdmin();
  const { saved, error } = await searchParams;
  const svc = createSupabaseServiceClient();
  const [{ data }, { data: setting }] = await Promise.all([
    svc
      .from("community_hosting_costs")
      .select("community_id, month, token_cents, token_by_model, app_token_cents, app_token_by_model, tokens_through, vercel_total_cents, vercel_by_service, database_total_cents, community_members, all_members, errors, refreshed_at, communities:community_id(name)")
      // The last two years, every community: newest month first, then by community so the order is fixed.
      .gte("month", monthStart(new Date(Date.UTC(new Date().getUTCFullYear() - 2, new Date().getUTCMonth(), 1))))
      .order("month", { ascending: false })
      .order("community_id", { ascending: true }),
    svc.from("hosting_cost_settings").select("database_monthly_cents").eq("id", true).maybeSingle(),
  ]);
  const rows = (data ?? []) as Row[];
  const databaseCents = (setting as { database_monthly_cents: number } | null)?.database_monthly_cents ?? 5000;
  const thisMonth = monthStart(new Date());

  // Month first: the whole app, then each community's part of it.
  const byMonth = new Map<string, Row[]>();
  for (const r of rows) {
    if (!byMonth.has(r.month)) byMonth.set(r.month, []);
    byMonth.get(r.month)!.push(r);
  }
  // The app's figures are the same on every community's row for a month; take
  // them from the row refreshed last, in case one community's row went stale
  // (its key removed, or a save that failed).
  const freshest = (rs: Row[]) => rs.reduce((a, b) => (b.refreshed_at > a.refreshed_at ? b : a));
  // Errors from the app-wide fetches go on the app's line, not each community's.
  const isAppError = (e: string) => e.startsWith("vercel ") || e.startsWith("anthropic (all keys) ");
  const nameOf = (r: Row) => (Array.isArray(r.communities) ? r.communities[0] : r.communities)?.name ?? "Community";

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="font-heading text-2xl">Hosting costs</h1>
        <p className="text-sm text-[color:var(--color-text-muted)]">
          What the app costs to run each month, and the part of it that belongs to each community with its own Anthropic key. The app&apos;s
          total is every key in the Anthropic organization, the whole Vercel bill and the database. A community&apos;s part is its own key in full, plus its share
          of Vercel and the database: its men divided by all men, platform admins left out of both. It updates every night and shows the last
          two years.
        </p>
      </header>

      {saved ? <p className="text-sm text-[color:var(--color-success)]">{saved}</p> : null}
      {error ? <p className="text-sm text-[color:var(--color-danger)]">{error}</p> : null}

      <div className="flex flex-wrap items-end gap-4">
        <form action={setDatabaseCost} className="flex items-end gap-2">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-heading tracking-widest text-[color:var(--color-text-muted)]">DATABASE PER MONTH ($)</span>
            <input
              name="dollars"
              defaultValue={(databaseCents / 100).toFixed(2)}
              inputMode="decimal"
              className="h-10 w-32 px-3 rounded-md bg-[color:var(--color-bg)] border border-[color:var(--color-border)]"
            />
          </label>
          <button type="submit" className="h-10 px-3 rounded-md border border-[color:var(--color-border)] text-xs font-heading tracking-widest">
            SAVE
          </button>
        </form>
        <form action={refreshHostingCosts}>
          <button type="submit" className="h-10 px-3 rounded-md border border-[color:var(--color-border)] text-xs font-heading tracking-widest">
            REFRESH NOW
          </button>
        </form>
      </div>
      <p className="text-xs text-[color:var(--color-text-muted)]">
        A new database figure applies to this month and later. Months that are over keep the figure and the member counts they had.
      </p>

      {byMonth.size === 0 ? (
        <p className="text-sm text-[color:var(--color-text-muted)]">
          There are no costs yet. A community shows here once it has its own Anthropic key and the nightly update has run. Tap Refresh now to run it.
        </p>
      ) : null}

      {[...byMonth.entries()].map(([month, monthRows]) => {
        const appRow = freshest(monthRows);
        const app = appCosts(appRow);
        const appErrors = appRow.errors.filter(isAppError);
        return (
          <section key={month} className="space-y-3">
            <h2 className="font-heading text-lg">
              {monthLabel(month)}
              {month === thisMonth ? <span className="text-xs text-[color:var(--color-text-muted)]"> · so far</span> : null}
            </h2>
            <ul className="divide-y divide-[color:var(--color-border)] border border-[color:var(--color-border)] rounded-[var(--radius-card)] overflow-hidden">
              <li className="p-4 space-y-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium">The whole app</p>
                  <p className="font-heading text-lg tabular-nums">{money(app.total)}</p>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-[color:var(--color-text-muted)]">Tokens (every key in the Anthropic organization)</dt>
                    <dd className="tabular-nums">{money(app.tokens)}</dd>
                  </div>
                  <div>
                    <dt className="text-[color:var(--color-text-muted)]">Hosting (Vercel)</dt>
                    <dd className="tabular-nums">{money(app.vercel)}</dd>
                  </div>
                  <div>
                    <dt className="text-[color:var(--color-text-muted)]">Database</dt>
                    <dd className="tabular-nums">{money(app.database)}</dd>
                  </div>
                </dl>
                <p className="text-xs text-[color:var(--color-text-muted)]">This month was last updated {when(appRow.refreshed_at)}.</p>
                {appErrors.length > 0 ? (
                  <ul className="text-xs text-[color:var(--color-danger)] space-y-0.5">
                    {appErrors.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                ) : null}
                <details className="text-xs">
                  <summary className="cursor-pointer text-[color:var(--color-text-muted)]">Breakdown</summary>
                  <div className="mt-2 grid gap-4 sm:grid-cols-2">
                    <Breakdown title="TOKENS BY MODEL (EVERY KEY)" items={appRow.app_token_by_model} />
                    <Breakdown title="VERCEL BY SERVICE" items={appRow.vercel_by_service} />
                  </div>
                </details>
              </li>
              {monthRows.map((r) => {
                const k = communityCosts(r);
                const pct = (k.share * 100).toFixed(1);
                const ofApp = percentOf(k.total, app.total);
                const ownErrors = r.errors.filter((e) => !isAppError(e));
                return (
                  <li key={r.community_id} className="p-4 space-y-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-medium text-[color:var(--color-accent)]">{nameOf(r)}</p>
                      <p className="font-heading text-lg tabular-nums">
                        {money(k.total)}
                        {ofApp != null ? <span className="text-xs text-[color:var(--color-text-muted)]"> · {ofApp.toFixed(1)}% of the app</span> : null}
                      </p>
                    </div>
                    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div>
                        <dt className="text-[color:var(--color-text-muted)]">Tokens (its own key)</dt>
                        <dd className="tabular-nums">{money(k.tokens)}</dd>
                      </div>
                      <div>
                        <dt className="text-[color:var(--color-text-muted)]">Hosting (Vercel {money(r.vercel_total_cents)} × {pct}%)</dt>
                        <dd className="tabular-nums">{money(k.hosting)}</dd>
                      </div>
                      <div>
                        <dt className="text-[color:var(--color-text-muted)]">Database ({money(r.database_total_cents)} × {pct}%)</dt>
                        <dd className="tabular-nums">{money(k.database)}</dd>
                      </div>
                    </dl>
                    <p className="text-xs text-[color:var(--color-text-muted)]">
                      The share is {r.community_members} of {r.all_members} men ({pct}%). Token costs are complete up to {when(r.tokens_through)}, and
                      this month was last updated {when(r.refreshed_at)}.
                    </p>
                    {ownErrors.length > 0 ? (
                      <ul className="text-xs text-[color:var(--color-danger)] space-y-0.5">
                        {ownErrors.map((e) => (
                          <li key={e}>{e}</li>
                        ))}
                      </ul>
                    ) : null}
                    <details className="text-xs">
                      <summary className="cursor-pointer text-[color:var(--color-text-muted)]">Breakdown</summary>
                      <div className="mt-2 grid gap-4 sm:grid-cols-2">
                        <Breakdown title="TOKENS BY MODEL (ITS OWN KEY)" items={r.token_by_model} />
                        <Breakdown title="VERCEL BY SERVICE (WHOLE BILL)" items={r.vercel_by_service} share={k.share} />
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
