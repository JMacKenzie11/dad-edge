import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Which Anthropic API key a model call uses (DECISIONS.md "A community's
 * own Anthropic key").
 *
 * A community can have its own key, kept in Vercel as
 * ANTHROPIC_API_KEY_<SLUG> (slug upper-cased, anything not a letter or
 * digit turned into _). A call made for a member whose community has one
 * goes out on that key; every other call uses ANTHROPIC_API_KEY.
 *
 * "His community" is his first-joined active membership in an active
 * community (ties on joined_at broken by community id), as the reminders
 * count it.
 *
 * "For a member" means, in order:
 *   1. the member named by withMemberKey(), for work that runs on his
 *      behalf with nobody signed in (cron jobs) or while someone else is
 *      signed in (a leader viewing him);
 *   2. otherwise the signed-in member of the current request.
 * withMainKey() forces the main key for admin tools that act on many
 * members. Anything else (scripts, jobs with no member, a lookup that
 * fails) uses the main key. Failing over to the main key only moves the
 * cost; it never stops the coach.
 *
 * The key is swapped in the provider's fetch, so none of the call sites
 * change and a new one is covered without remembering to.
 */

const memberContext = new AsyncLocalStorage<{ userId: string | null }>();

/** Run fn so the model calls inside it are billed to this member's community key. */
export function withMemberKey<T>(userId: string, fn: () => T): T {
  return memberContext.run({ userId }, fn);
}

/**
 * Run fn on the main key whoever is signed in: admin tools that act on
 * many members (jobs run from /admin/jobs, help regeneration). A
 * withMemberKey inside still bills that member.
 */
export function withMainKey<T>(fn: () => T): T {
  return memberContext.run({ userId: null }, fn);
}

/**
 * Slugs are lowercase letters, digits and hyphens (the community form
 * enforces it), so this never maps two slugs to one name.
 */
export function communityKeyEnvName(slug: string): string {
  return `ANTHROPIC_API_KEY_${slug.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
}

type Env = Record<string, string | undefined>;

export type KeyRouterDeps = {
  env: Env;
  /** Slug of the member's first-joined active community, or null. */
  communitySlug: (userId: string) => Promise<string | null>;
  /** The signed-in member of the current request, or null outside one. */
  sessionUserId: () => Promise<string | null>;
  now?: () => number;
};

const SLUG_TTL_MS = 5 * 60 * 1000;
const SLUG_CACHE_MAX = 2000;

export function createKeyRouter(deps: KeyRouterDeps) {
  const now = deps.now ?? Date.now;
  const slugCache = new Map<string, { slug: string | null; at: number }>();

  async function slugFor(userId: string): Promise<string | null> {
    const hit = slugCache.get(userId);
    if (hit && now() - hit.at < SLUG_TTL_MS) return hit.slug;
    const slug = await deps.communitySlug(userId);
    if (slugCache.size >= SLUG_CACHE_MAX) slugCache.clear();
    slugCache.set(userId, { slug, at: now() });
    return slug;
  }

  /** The community key for this call, or null for the main key. */
  async function keyForCurrentCall(): Promise<string | null> {
    try {
      const store = memberContext.getStore();
      const userId = store ? store.userId : await deps.sessionUserId();
      if (!userId) return null;
      const slug = await slugFor(userId);
      if (!slug) return null;
      const key = deps.env[communityKeyEnvName(slug)]?.trim();
      return key ? key : null;
    } catch (err) {
      console.warn("[model-key] community key lookup failed; using the main key:", err instanceof Error ? err.message : err);
      return null;
    }
  }

  /** A fetch for the Anthropic provider that puts the community key on the request. */
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const key = await keyForCurrentCall();
    if (!key) return globalThis.fetch(input, init);
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
    headers.set("x-api-key", key);
    return globalThis.fetch(input, { ...init, headers });
  };

  return { keyForCurrentCall, fetch };
}
