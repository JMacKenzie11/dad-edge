import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateText } from "ai";

// The signed-in member and his first community, without a database.
const session = { userId: null as string | null };
vi.mock("./model-key-lookups", () => ({
  signedInUserId: async () => session.userId,
  firstCommunitySlug: async (id: string) => (id === "alice" ? "iron-dads" : id === "bob" ? "other" : null),
}));

const { mainModel, utilityModel } = await import("./model-config");
const { withMemberKey } = await import("./model-key");

const reply = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "test-model",
  content: [{ type: "text", text: "ok" }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
};

let keys: (string | null)[] = [];
let bodies: Record<string, unknown>[] = [];

beforeEach(() => {
  keys = [];
  bodies = [];
  vi.stubEnv("ANTHROPIC_API_KEY", "main-key");
  vi.stubEnv("ANTHROPIC_API_KEY_IRON_DADS", "iron-key");
  vi.stubEnv("ANTHROPIC_MODEL", "test-model");
  vi.stubEnv("ANTHROPIC_UTILITY_MODEL", "test-utility");
  vi.stubGlobal("fetch", async (_url: unknown, init?: RequestInit) => {
    keys.push(new Headers(init?.headers).get("x-api-key"));
    if (typeof init?.body === "string") bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify(reply), { headers: { "content-type": "application/json" } });
  });
});

afterEach(() => {
  session.userId = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("model calls use the member's community key", () => {
  it("a signed-in member of a community with its own key uses it, on both tiers", async () => {
    session.userId = "alice";
    await generateText({ model: mainModel(), prompt: "hi" });
    await generateText({ model: utilityModel(), prompt: "hi" });
    expect(keys).toEqual(["iron-key", "iron-key"]);
  });

  it("a member of a community without one uses the main key", async () => {
    session.userId = "bob";
    await generateText({ model: mainModel(), prompt: "hi" });
    expect(keys).toEqual(["main-key"]);
  });

  it("with nobody signed in, the main key", async () => {
    await generateText({ model: utilityModel(), prompt: "hi" });
    expect(keys).toEqual(["main-key"]);
  });

  it("work done for a named member uses his community key", async () => {
    session.userId = "bob";
    await withMemberKey("alice", () => generateText({ model: utilityModel(), prompt: "hi" }));
    expect(keys).toEqual(["iron-key"]);
  });
});

describe("admin tools", () => {
  it("help generation uses the main key even when the admin's community has its own", async () => {
    session.userId = "alice";
    const { withMainKey } = await import("./model-key");
    await withMainKey(() => generateText({ model: utilityModel(), prompt: "hi" }));
    expect(keys).toEqual(["main-key"]);
  });
});

// FM: the coach was down 2026-12-12 to 12-28. Sonnet 5.5 rejects
// thinking "disabled" with a 400, and every coach reply failed.
describe("thinking off, in the form each model accepts", () => {
  it("claude-sonnet-5-5 gets between_tools, its lowest setting", async () => {
    vi.stubEnv("ANTHROPIC_MODEL", "claude-sonnet-5-5");
    await generateText({ model: mainModel(), prompt: "hi" });
    expect(bodies.at(-1)?.thinking).toEqual({ type: "between_tools" });
  });

  it("claude-sonnet-5 still gets disabled", async () => {
    vi.stubEnv("ANTHROPIC_UTILITY_MODEL", "claude-sonnet-5");
    await generateText({ model: utilityModel(), prompt: "hi" });
    expect(bodies.at(-1)?.thinking).toEqual({ type: "disabled" });
  });
});
