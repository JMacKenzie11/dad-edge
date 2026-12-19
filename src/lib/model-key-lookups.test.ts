import { afterEach, describe, expect, it, vi } from "vitest";

const cookieState: { store: object | null } = { store: null };
const getUser = vi.fn(async () => ({ data: { user: { id: "alice" } } }));

vi.mock("next/headers", () => ({
  cookies: async () => {
    if (!cookieState.store) throw new Error("`cookies` was called outside a request scope.");
    return cookieState.store;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser } }),
}));

const { signedInUserId } = await import("./model-key-lookups");

afterEach(() => {
  cookieState.store = null;
  getUser.mockClear();
});

describe("signedInUserId", () => {
  it("is null outside a request, without asking Auth", async () => {
    expect(await signedInUserId()).toBeNull();
    expect(getUser).not.toHaveBeenCalled();
  });

  it("asks Auth once per request, however many model calls it makes", async () => {
    cookieState.store = {};
    const ids = await Promise.all([signedInUserId(), signedInUserId(), signedInUserId()]);
    expect(ids).toEqual(["alice", "alice", "alice"]);
    expect(getUser).toHaveBeenCalledTimes(1);
    cookieState.store = {}; // the next request
    await signedInUserId();
    expect(getUser).toHaveBeenCalledTimes(2);
  });
});
