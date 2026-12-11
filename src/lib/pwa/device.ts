/**
 * Which device and browser the member is on, and what that means for
 * installing the app and for notifications. Pure: give it the user agent
 * and touch-point count, get back what the profile cards should say. One
 * test per row in device.test.ts.
 *
 * DECISIONS.md "Installable app and push notifications".
 */

export type Os = "ios" | "android" | "mac" | "windows" | "other";
export type Browser = "safari" | "chrome" | "edge" | "firefox" | "samsung" | "other";

export type Device = {
  os: Os;
  browser: Browser;
  /** iPad reports itself as a Mac; touch points give it away. */
  ipad: boolean;
  /** Safari's major version (from "Version/NN"), when it's Safari. */
  safariMajor: number | null;
  /** Firefox's major version, when it's Firefox. */
  firefoxMajor: number | null;
};

export function detectDevice(ua: string, maxTouchPoints = 0): Device {
  const macLike = /Macintosh|Mac OS X/.test(ua) && !/iPhone|iPad|iPod/.test(ua);
  const ipad = /iPad/.test(ua) || (macLike && maxTouchPoints > 1);
  let os: Os = "other";
  if (/iPhone|iPad|iPod/.test(ua) || ipad) os = "ios";
  else if (/Android/.test(ua)) os = "android";
  else if (/Windows/.test(ua)) os = "windows";
  else if (macLike) os = "mac";

  let browser: Browser = "other";
  if (/Edg(A|iOS)?\//.test(ua)) browser = "edge";
  else if (/Firefox\/|FxiOS\//.test(ua)) browser = "firefox";
  else if (/SamsungBrowser\//.test(ua)) browser = "samsung";
  else if (/Chrome\/|CriOS\//.test(ua)) browser = "chrome";
  else if (/Version\/[\d.]+.*Safari\//.test(ua)) browser = "safari";

  const safariMajor = browser === "safari" ? Number(ua.match(/Version\/(\d+)/)?.[1] ?? NaN) : NaN;
  const firefoxMajor = browser === "firefox" ? Number(ua.match(/(?:Firefox|FxiOS)\/(\d+)/)?.[1] ?? NaN) : NaN;
  return {
    os,
    browser,
    ipad,
    safariMajor: Number.isFinite(safariMajor) ? safariMajor : null,
    firefoxMajor: Number.isFinite(firefoxMajor) ? firefoxMajor : null,
  };
}

/**
 * How to install on this device. `button` means the card shows an Install
 * button when the browser has offered the install (beforeinstallprompt),
 * with `steps` as the fallback. Null hides the card rather than guess.
 */
export type InstallHow = { button: boolean; steps: string };

export function installHow(d: Device): InstallHow | null {
  if (d.os === "ios") {
    return { button: false, steps: "Tap Share, then Add to Home Screen." };
  }
  if (d.browser === "firefox") {
    if (d.os === "windows" && (d.firefoxMajor ?? 0) >= 143) {
      return { button: false, steps: "Click the web apps icon in the address bar, then Add to taskbar." };
    }
    return { button: false, steps: "Firefox can't install apps here. Open this page in Chrome or Edge to install it." };
  }
  if (d.os === "android") {
    return { button: true, steps: "Open the browser's menu, then tap Install app or Add to Home screen." };
  }
  if (d.os === "mac" && d.browser === "safari") {
    if ((d.safariMajor ?? 0) >= 17) {
      return { button: false, steps: "In the menu bar, choose File, then Add to Dock." };
    }
    return { button: false, steps: "This version of Safari can't add apps to the Dock. Open this page in Chrome or Edge to install it." };
  }
  if ((d.os === "mac" || d.os === "windows" || d.os === "other") && (d.browser === "chrome" || d.browser === "edge")) {
    return { button: true, steps: "Click the install icon at the right end of the address bar, or open the browser's menu and choose Install." };
  }
  return null;
}

/**
 * Where notifications stand on this device before permission is even
 * asked. iPhone and iPad only have web push inside the app added to the
 * Home Screen (iOS 16.4 and later).
 */
export function needsHomeScreen(d: Device, installed: boolean): boolean {
  return d.os === "ios" && !installed;
}

/** Where to unblock notifications on this device, as one sentence. */
export function unblockHow(d: Device, installed: boolean): string {
  if (d.os === "ios") {
    return "Open Settings, then Notifications, then Dad Edge OS, and turn on Allow Notifications.";
  }
  if (d.os === "android") {
    return "Open the browser's settings for this site and allow Notifications.";
  }
  if (d.os === "mac" && d.browser === "safari") {
    return installed
      ? "Open System Settings, then Notifications, then Dad Edge OS, and allow notifications."
      : "In Safari, open Settings, then Websites, then Notifications, and allow this site.";
  }
  if (d.browser === "chrome" || d.browser === "edge") {
    const system =
      d.os === "mac"
        ? " If they still don't arrive, open System Settings, then Notifications, and allow them for your browser."
        : d.os === "windows"
          ? " If they still don't arrive, open Windows Settings, then System, then Notifications, and allow them for your browser."
          : "";
    return `Click the icon to the left of the address, open Site settings, and allow Notifications.${system}`;
  }
  if (d.browser === "firefox") {
    return "Click the icon to the left of the address, then Permissions, and allow notifications.";
  }
  return "Allow notifications for this site in your browser's settings.";
}

const BROWSER_NAME: Record<Browser, string> = {
  safari: "Safari",
  chrome: "Chrome",
  edge: "Edge",
  firefox: "Firefox",
  samsung: "Samsung Internet",
  other: "Browser",
};

/** A short name for this device in the list of devices with notifications on. */
export function deviceLabel(d: Device): string {
  if (d.os === "ios") return d.ipad ? "iPad" : "iPhone";
  if (d.os === "android") return `${BROWSER_NAME[d.browser]} on Android`;
  if (d.os === "mac") return `${BROWSER_NAME[d.browser]} on Mac`;
  if (d.os === "windows") return `${BROWSER_NAME[d.browser]} on Windows`;
  return BROWSER_NAME[d.browser];
}
