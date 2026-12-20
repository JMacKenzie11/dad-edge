import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/admin", () => ({ requirePlatformAdmin: vi.fn(async () => ({ id: "admin-1" })) }));
vi.mock("@/lib/audit", () => ({ auditLog: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/service", () => ({ createSupabaseServiceClient: vi.fn() }));
const runHostingCosts = vi.fn();
vi.mock("@/lib/jobs/hosting-costs", () => ({ runHostingCosts: (now: Date) => runHostingCosts(now) }));

import { refreshHostingCosts } from "./actions";

const target = async () => {
  try {
    await refreshHostingCosts();
  } catch (e) {
    return decodeURIComponent(String((e as Error).message).replace(/^REDIRECT /, ""));
  }
  throw new Error("no redirect");
};

describe("refreshHostingCosts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T18:30:00Z"));
    runHostingCosts.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("says when it finished, in Central time, so a second tap visibly changes the page", async () => {
    runHostingCosts.mockResolvedValue({ job: "hosting-costs", ok: true, processed: 1, errors: [] });
    expect(await target()).toBe("/admin/costs?saved=Refreshed at 12:30:00 PM CST.");
  });

  it("shows the errors when the run fails", async () => {
    runHostingCosts.mockResolvedValue({ job: "hosting-costs", ok: false, errors: ["vercel 2026-12-01: Vercel billing 404"] });
    expect(await target()).toBe("/admin/costs?error=vercel 2026-12-01: Vercel billing 404");
  });
});
