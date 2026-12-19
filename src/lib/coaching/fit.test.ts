import { describe, expect, it, vi } from "vitest";
import { createKeyRouter } from "@/lib/model-key";

// Each fit judgment records which key it would go out on. The router here
// has no signed-in member, as in the cron, so only withMemberKey can pick
// the community key.
const router = createKeyRouter({
  env: { ANTHROPIC_API_KEY_IRON_DADS: "iron-key" },
  communitySlug: async (id) => (id === "alice" ? "iron-dads" : "other"),
  sessionUserId: async () => "leader-signed-in",
});
const keysUsed: (string | null)[] = [];

vi.mock("ai", () => ({
  generateObject: async () => {
    keysUsed.push(await router.keyForCurrentCall());
    return { object: { verdict: "fits" } };
  },
}));
vi.mock("@/lib/model-config", () => ({ utilityModel: () => "m", utilityModelIdOrUnset: () => "m" }));

const { judgeMissingFits } = await import("./fit");

/** A stand-in for the service client: every chain resolves to the table's rows. */
function fakeSvc(tables: Record<string, unknown[]>) {
  return {
    from(table: string) {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "in", "not", "gte", "order", "range", "upsert"]) chain[m] = () => chain;
      chain.then = (res: (v: unknown) => unknown) => res({ data: tables[table] ?? [], error: null });
      return chain;
    },
  };
}

describe("judgeMissingFits", () => {
  it("bills each judgment to the community of the man whose mission it is", async () => {
    const goal = { id: "g1", focus_area: "B", desired_end_state: "Run a 10k", current_state: null };
    const svc = fakeSvc({
      missions: [
        { id: "m1", user_id: "alice", description: "Run 3 miles", quarterly_goal_id: "g1", goal },
        { id: "m2", user_id: "bob", description: "Run 4 miles", quarterly_goal_id: "g1", goal },
      ],
      mission_goal_fit: [],
    });
    const res = await judgeMissingFits(svc as never, { userIds: ["alice", "bob"], from: "2026-12-01", concurrency: 1 });
    expect(res.judged).toBe(2);
    expect(keysUsed).toEqual(["iron-key", null]);
  });
});
