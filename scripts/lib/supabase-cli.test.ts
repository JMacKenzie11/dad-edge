import { describe, expect, it } from "vitest";
import { queryArgs } from "./supabase-cli";

describe("queryArgs", () => {
  it("never passes --yes unless SUPABASE_AGENT_CONFIRM=1", () => {
    expect(queryArgs("/tmp/q.sql", {})).not.toContain("--yes");
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "true" })).not.toContain("--yes");
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "0" })).not.toContain("--yes");
  });
  it("passes --yes when SUPABASE_AGENT_CONFIRM=1", () => {
    expect(queryArgs("/tmp/q.sql", { SUPABASE_AGENT_CONFIRM: "1" })).toEqual([
      "db", "query", "--linked", "-f", "/tmp/q.sql", "-o", "json", "--yes",
    ]);
  });
});
