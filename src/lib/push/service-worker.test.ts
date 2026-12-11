import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * public/sw.js handles notifications and nothing else. A worker that
 * answers page loads can take Safari pages down with it, and every page is
 * a member's private data that mustn't be kept on the device. DECISIONS.md
 * "Installable app and push notifications".
 */
const sw = readFileSync(join(__dirname, "../../../public/sw.js"), "utf8")
  // Comments may name what's banned; only code counts.
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\/\/.*$/gm, "");

describe("service worker", () => {
  it("has no fetch handler", () => {
    expect(sw).not.toMatch(/addEventListener\(\s*["']fetch["']/);
    expect(sw).not.toMatch(/\bonfetch\b/);
  });

  it("keeps no cache", () => {
    expect(sw).not.toMatch(/caches\.open|cache\.put|cache\.add/);
  });

  it("only opens paths inside the app", () => {
    expect(sw).toMatch(/function appPath/);
    expect(sw).toMatch(/appPath\(event\.notification\.data/);
    expect(sw).toMatch(/appPath\(msg\.url\)/);
  });
});
