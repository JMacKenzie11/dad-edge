/**
 * The two lookups model-key.ts needs, kept apart so its logic is tested
 * without a database. Imported lazily: scripts that load model-config
 * never touch next/headers until a call actually needs a member.
 */

/** The signed-in member of the current request, or null outside a request. */
export async function signedInUserId(): Promise<string | null> {
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/** Slug of the member's first-joined active community, or null. */
export async function firstCommunitySlug(userId: string): Promise<string | null> {
  const { createSupabaseServiceClient } = await import("@/lib/supabase/service");
  const svc = createSupabaseServiceClient();
  const { data, error } = await svc
    .from("memberships")
    .select("joined_at, communities:community_id!inner(slug, status)")
    .eq("user_id", userId)
    .eq("status", "active")
    .eq("communities.status", "active")
    .order("joined_at", { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  const row = (data ?? [])[0] as { communities: { slug: string } | { slug: string }[] | null } | undefined;
  const c = Array.isArray(row?.communities) ? row?.communities[0] : row?.communities;
  return c?.slug ?? null;
}
