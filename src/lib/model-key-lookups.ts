/**
 * The two lookups model-key.ts needs, kept apart so its logic is tested
 * without a database. model-config imports this file lazily, so scripts
 * that load model-config never touch next/headers until a call needs a
 * member.
 */
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

/**
 * One answer per request: a coach turn or an ITC step makes several model
 * calls, and each would otherwise ask Supabase Auth again. Keyed on the
 * request's cookie store, which Next keeps for the life of the request.
 */
const perRequest = new WeakMap<object, Promise<string | null>>();

/** The signed-in member of the current request, or null outside a request. */
export async function signedInUserId(): Promise<string | null> {
  let store: object;
  try {
    store = await cookies();
  } catch {
    // Outside a request (a script, a test, a cron run after the response):
    // nobody is signed in. Expected, so no warning.
    return null;
  }
  let pending = perRequest.get(store);
  if (!pending) {
    pending = (async () => {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.auth.getUser();
      return data.user?.id ?? null;
    })();
    perRequest.set(store, pending);
  }
  return pending;
}

/** Slug of the member's first-joined active community, or null. */
export async function firstCommunitySlug(userId: string): Promise<string | null> {
  const svc = createSupabaseServiceClient();
  const { data, error } = await svc
    .from("memberships")
    .select("joined_at, communities:community_id!inner(slug, status)")
    .eq("user_id", userId)
    .eq("status", "active")
    .eq("communities.status", "active")
    .order("joined_at", { ascending: true })
    // Admins were added to every community in one insert, so their
    // joined_at values tie; the id keeps the answer the same every time.
    .order("community_id", { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  const row = (data ?? [])[0] as { communities: { slug: string } | { slug: string }[] | null } | undefined;
  const c = Array.isArray(row?.communities) ? row?.communities[0] : row?.communities;
  return c?.slug ?? null;
}
