import { describe, expect, it } from "vitest";
import { detectDevice, deviceLabel, installHow, needsHomeScreen, unblockHow } from "./device";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  // iPadOS asks for the desktop site: identical to Mac Safari but with touch.
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  macSafari18:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  macSafari16:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  winEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  winChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  android:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  winFirefox143: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0",
  winFirefox130: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0",
  macFirefox: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:143.0) Gecko/20100101 Firefox/143.0",
  linuxOther: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) SomeBrowser/1.0",
};

describe("detectDevice", () => {
  it("reads an iPhone", () => {
    expect(detectDevice(UA.iphoneSafari)).toMatchObject({ os: "ios", browser: "safari", ipad: false });
  });
  it("treats a touch 'Mac' as an iPad", () => {
    expect(detectDevice(UA.ipad, 5)).toMatchObject({ os: "ios", ipad: true });
  });
  it("leaves a real Mac as a Mac", () => {
    expect(detectDevice(UA.macSafari18, 0)).toMatchObject({ os: "mac", browser: "safari", safariMajor: 18 });
  });
  it("tells Edge from Chrome", () => {
    expect(detectDevice(UA.winEdge).browser).toBe("edge");
    expect(detectDevice(UA.winChrome).browser).toBe("chrome");
  });
  it("reads Firefox's version", () => {
    expect(detectDevice(UA.winFirefox143)).toMatchObject({ os: "windows", browser: "firefox", firefoxMajor: 143 });
  });
});

describe("installHow: one row per device", () => {
  it("iPhone, any browser: Share, then Add to Home Screen", () => {
    expect(installHow(detectDevice(UA.iphoneSafari))?.steps).toMatch(/Share, then Add to Home Screen/);
    expect(installHow(detectDevice(UA.iphoneChrome))?.steps).toMatch(/Share, then Add to Home Screen/);
  });
  it("iPad: Share, then Add to Home Screen", () => {
    expect(installHow(detectDevice(UA.ipad, 5))?.steps).toMatch(/Add to Home Screen/);
  });
  it("Mac Safari 17+: File, then Add to Dock", () => {
    expect(installHow(detectDevice(UA.macSafari18))).toEqual({ button: false, steps: expect.stringMatching(/File, then Add to Dock/) });
  });
  it("Mac Safari before 17: send them to Chrome or Edge", () => {
    expect(installHow(detectDevice(UA.macSafari16))?.steps).toMatch(/can't add apps to the Dock.*Chrome or Edge/);
  });
  it("Chrome or Edge on a computer: the Install button, else the address bar", () => {
    for (const ua of [UA.macChrome, UA.winChrome, UA.winEdge]) {
      expect(installHow(detectDevice(ua))).toEqual({ button: true, steps: expect.stringMatching(/install icon .* address bar/) });
    }
  });
  it("Android: the Install button, else the browser's menu", () => {
    expect(installHow(detectDevice(UA.android))).toEqual({ button: true, steps: expect.stringMatching(/Install app or Add to Home screen/) });
  });
  it("Firefox 143+ on Windows: Add to taskbar", () => {
    expect(installHow(detectDevice(UA.winFirefox143))?.steps).toMatch(/Add to taskbar/);
  });
  it("Firefox elsewhere: can't install here", () => {
    expect(installHow(detectDevice(UA.winFirefox130))?.steps).toMatch(/Firefox can't install apps here/);
    expect(installHow(detectDevice(UA.macFirefox))?.steps).toMatch(/Firefox can't install apps here/);
  });
  it("anything else: hide the card", () => {
    expect(installHow(detectDevice(UA.linuxOther))).toBeNull();
  });
});

describe("notifications on this device", () => {
  it("an iPhone needs the Home Screen app first", () => {
    expect(needsHomeScreen(detectDevice(UA.iphoneSafari), false)).toBe(true);
    expect(needsHomeScreen(detectDevice(UA.iphoneSafari), true)).toBe(false);
    expect(needsHomeScreen(detectDevice(UA.macChrome), false)).toBe(false);
  });
  it("says where to unblock, per device", () => {
    expect(unblockHow(detectDevice(UA.iphoneSafari), true)).toMatch(/^Open Settings, then Notifications, then Dad Edge OS/);
    expect(unblockHow(detectDevice(UA.macSafari18), true)).toMatch(/System Settings, then Notifications, then Dad Edge OS/);
    expect(unblockHow(detectDevice(UA.macSafari18), false)).toMatch(/Safari, open Settings, then Websites, then Notifications/);
    expect(unblockHow(detectDevice(UA.macChrome), false)).toMatch(/Site settings.*System Settings/);
    expect(unblockHow(detectDevice(UA.winEdge), false)).toMatch(/Site settings.*Windows Settings/);
    expect(unblockHow(detectDevice(UA.winFirefox143), false)).toMatch(/Permissions/);
    expect(unblockHow(detectDevice(UA.android), false)).toMatch(/site and allow Notifications/);
  });
  it("labels devices", () => {
    expect(deviceLabel(detectDevice(UA.iphoneSafari))).toBe("iPhone");
    expect(deviceLabel(detectDevice(UA.ipad, 5))).toBe("iPad");
    expect(deviceLabel(detectDevice(UA.macChrome))).toBe("Chrome on Mac");
    expect(deviceLabel(detectDevice(UA.winEdge))).toBe("Edge on Windows");
    expect(deviceLabel(detectDevice(UA.android))).toBe("Chrome on Android");
  });
});
