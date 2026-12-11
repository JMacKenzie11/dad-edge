/**
 * Chrome and Edge offer the install once, early (beforeinstallprompt),
 * often before the member reaches his profile. The signed-in shell starts
 * listening on its first page (src/components/pwa/pwa-bridge.tsx), holds the
 * event, and the install card's button replays it later. Browser-only.
 */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let held: InstallPromptEvent | null = null;
let listening = false;
const watchers = new Set<() => void>();

function changed() {
  for (const w of watchers) w();
}

export function listenForInstallPrompt(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // no browser bar of its own; the card offers it
    held = e as InstallPromptEvent;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    held = null;
    changed();
  });
}

export function canPromptInstall(): boolean {
  return held !== null;
}

/** Shows the browser's install dialog. True if the member accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = held;
  if (!e) return false;
  held = null; // an event can be prompted once
  changed();
  await e.prompt();
  const { outcome } = await e.userChoice;
  return outcome === "accepted";
}

/** Re-render hook for the card: called whenever the held prompt changes. */
export function watchInstallPrompt(fn: () => void): () => void {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

/** True inside the installed app (its own window), false in a browser tab. */
export function runningInstalled(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}
