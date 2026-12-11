import { describe, expect, it } from "vitest";
import { queryArgs } from "./supabase-cli";
import { DEV_PROJECT_REFS, PROD_PROJECT_REF } from "./target";

const DEV = DEV_PROJECT_REFS[0];

describe("queryArgs", () => {
  it("never passes --yes unless SUPABASE_AGENT_CONFIRM=1", () => {
    expect(queryArgs("/tmp/q.sql", {}, DEV)).not.toContain("--yes");
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "true" }, DEV)).not.toContain("--yes");
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "0" }, DEV)).not.toContain("--yes");
  });

  it("passes --yes on dev when SUPABASE_AGENT_CONFIRM=1", () => {
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "1" }, DEV)).toEqual([
      "db", "query", "--linked", "-f", "/tmp/q.sql", "-o", "json", "--yes",
    ]);
  });

  it("on production, SUPABASE_AGENT_CONFIRM alone is not enough", () => {
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "1" }, PROD_PROJECT_REF)).not.toContain("--yes");
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "1", MIGRATE_PROD_CONFIRM: "wrong" }, PROD_PROJECT_REF)).not.toContain("--yes");
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "1", MIGRATE_PROD_CONFIRM: PROD_PROJECT_REF }, PROD_PROJECT_REF)).toContain("--yes");
  });

  it("an unknown or missing link never gets --yes", () => {
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "1" }, "aaaaaaaaaaaaaaaaaaaa")).not.toContain("--yes");
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "1" }, null)).not.toContain("--yes");
  });
});
