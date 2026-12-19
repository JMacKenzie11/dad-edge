import { afterEach, describe, expect, it, vi } from "vitest";
import { communityKeyEnvName, createKeyRouter, withMainKey, withMemberKey } from "./model-key";

const env = {
  ANTHROPIC_API_KEY: "main",
  ANTHROPIC_API_KEY_IRON_DADS: "iron-key",
};
const slugs: Record<string, string | null> = { alice: "iron-dads", bob: "other", carl: null };

function router(session: string | null = null, over: Partial<Parameters<typeof createKeyRouter>[0]> = {}) {
  return createKeyRouter({
    env,
    communitySlug: async (id) => slugs[id] ?? null,
    sessionUserId: async () => session,
    ...over,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("communityKeyEnvName", () => {
  it("upper-cases the slug and turns other characters into _", () => {
    expect(communityKeyEnvName("iron-dads")).toBe("ANTHROPIC_API_KEY_IRON_DADS");
    expect(communityKeyEnvName("st.louis 2")).toBe("ANTHROPIC_API_KEY_ST_LOUIS_2");
  });
});

describe("keyForCurrentCall", () => {
  it("uses the community key for a signed-in member of that community", async () => {
    expect(await router("alice").keyForCurrentCall()).toBe("iron-key");
  });

  it("uses the main key (null) for a member of a community with no key", async () => {
    expect(await router("bob").keyForCurrentCall()).toBeNull();
  });

  it("uses the main key for a member with no active community", async () => {
    expect(await router("carl").keyForCurrentCall()).toBeNull();
  });

  it("uses the main key with nobody signed in", async () => {
    expect(await router(null).keyForCurrentCall()).toBeNull();
  });

  it("prefers the member named by withMemberKey over the signed-in one", async () => {
    const r = router("bob");
    expect(await withMemberKey("alice", () => r.keyForCurrentCall())).toBe("iron-key");
    expect(await withMemberKey("bob", () => router("alice").keyForCurrentCall())).toBeNull();
  });

  it("withMainKey uses the main key even for a signed-in member with a community key", async () => {
    const r = router("alice");
    expect(await withMainKey(() => r.keyForCurrentCall())).toBeNull();
  });

  it("a withMemberKey inside withMainKey still bills that member", async () => {
    const r = router(null);
    expect(await withMainKey(() => withMemberKey("alice", () => r.keyForCurrentCall()))).toBe("iron-key");
  });

  it("keeps the named member across awaits", async () => {
    const r = router(null);
    const got = await withMemberKey("alice", async () => {
      await new Promise((res) => setTimeout(res, 1));
      return r.keyForCurrentCall();
    });
    expect(got).toBe("iron-key");
  });

  it("falls back to the main key when a lookup throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = router(null, { sessionUserId: async () => { throw new Error("cookies() outside a request"); } });
    expect(await r.keyForCurrentCall()).toBeNull();
    const r2 = router("alice", { communitySlug: async () => { throw new Error("db down"); } });
    expect(await r2.keyForCurrentCall()).toBeNull();
    warn.mockRestore();
  });

  it("ignores a blank community key", async () => {
    const r = router("alice", { env: { ...env, ANTHROPIC_API_KEY_IRON_DADS: "  " } });
    expect(await r.keyForCurrentCall()).toBeNull();
  });

  it("caches the community lookup for five minutes", async () => {
    let t = 0;
    const lookup = vi.fn(async () => "iron-dads");
    const r = router("alice", { communitySlug: lookup, now: () => t });
    await r.keyForCurrentCall();
    await r.keyForCurrentCall();
    expect(lookup).toHaveBeenCalledTimes(1);
    t = 5 * 60 * 1000;
    await r.keyForCurrentCall();
    expect(lookup).toHaveBeenCalledTimes(2);
  });
});

describe("fetch", () => {
  it("replaces x-api-key with the community key", async () => {
    const seen: Headers[] = [];
    vi.stubGlobal("fetch", async (_u: unknown, init?: RequestInit) => {
      seen.push(new Headers(init?.headers));
      return new Response("{}");
    });
    await router("alice").fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": "main", "anthropic-version": "2023-06-01" },
    });
    expect(seen[0].get("x-api-key")).toBe("iron-key");
    expect(seen[0].get("anthropic-version")).toBe("2023-06-01");
  });

  it("keeps a Request's own headers when called without init", async () => {
    const seen: Headers[] = [];
    vi.stubGlobal("fetch", async (_u: unknown, init?: RequestInit) => {
      seen.push(new Headers(init?.headers));
      return new Response("{}");
    });
    const req = new Request("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": "main", "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: "{}",
    });
    await router("alice").fetch(req);
    expect(seen[0].get("x-api-key")).toBe("iron-key");
    expect(seen[0].get("anthropic-version")).toBe("2023-06-01");
    expect(seen[0].get("content-type")).toBe("application/json");
  });

  it("leaves the request alone when the main key applies", async () => {
    const seen: Headers[] = [];
    vi.stubGlobal("fetch", async (_u: unknown, init?: RequestInit) => {
      seen.push(new Headers(init?.headers));
      return new Response("{}");
    });
    await router("bob").fetch("https://api.anthropic.com/v1/messages", { headers: { "x-api-key": "main" } });
    expect(seen[0].get("x-api-key")).toBe("main");
  });
});
