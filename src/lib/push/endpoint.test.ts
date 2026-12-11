import { describe, expect, it } from "vitest";
import { isPushServiceEndpoint } from "./endpoint";

describe("isPushServiceEndpoint", () => {
  it("accepts the browsers' own push services", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/abc123",
      // What Chrome hands out now (seen 2026-12-11, Chrome for Testing build 1243).
      "https://jmt17.google.com/fcm/send/abc123",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/QF8abc",
      "https://api.push.apple.com/3/device/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isPushServiceEndpoint(ok), ok).toBe(true);
    }
  });

  it("refuses anything the server shouldn't be made to call", () => {
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/abc", // not https
      "https://fcm.googleapis.com:8443/fcm/send/abc", // a port
      "https://user:pw@fcm.googleapis.com/x", // credentials
      "https://fcm.googleapis.com.evil.example/x", // lookalike suffix
      "https://evilfcm.googleapis.com/x", // not the exact host
      "https://evil.google.com/fcm/send/x", // only Google's jmtNN push hosts
      "https://jmt.google.com/x",
      "https://jmt17.google.com/some/other/path", // push path only
      "https://jmt0.google.com/fcm/send/x", // no leading zero
      "https://jmt0000000000.google.com/fcm/send/x", // no made-up numbers
      "https://jmt17.google.com.evil.example/x",
      "https://push.apple.com/x", // bare suffix, no subdomain
      "https://notify.windows.com/x",
      "https://169.254.169.254/latest/meta-data", // cloud metadata
      "https://localhost/x",
      "https://dadedgeoperatingsystem.com/api/cron/daily",
      "not a url",
      "",
      "https://fcm.googleapis.com/" + "a".repeat(1000), // too long
    ]) {
      expect(isPushServiceEndpoint(bad), bad).toBe(false);
    }
    expect(isPushServiceEndpoint(undefined)).toBe(false);
    expect(isPushServiceEndpoint(42)).toBe(false);
  });
});
