"use client";

import { useCallback, useEffect, useState } from "react";
import { detectDevice, needsHomeScreen, unblockHow } from "@/lib/pwa/device";
import { runningInstalled } from "@/lib/pwa/install-prompt";
import { currentSubscription, pushSupported, turnOff, turnOn } from "@/lib/push/client";
import { pushPublicKey, sendTest, subscriptionState, type PushDevice } from "./push-actions";

/**
 * Turns notifications on for THIS device. One state at a time:
 *   home-screen  iPhone or iPad outside the installed app (web push only
 *                exists there for Home Screen apps, iOS 16.4+)
 *   unsupported  no service worker, PushManager or Notification
 *   blocked      permission denied; says where to unblock on this device
 *   off          Turn on
 *   on           Send a test, Turn off, and his devices that are on
 * "On" means the browser has a subscription AND the server has it for him.
 */
type State = "loading" | "home-screen" | "unsupported" | "blocked" | "off" | "on" | "not-configured";

const card =
  "p-4 rounded-[var(--radius-card)] bg-[color:var(--color-surface)] border border-[color:var(--color-border)] space-y-3";
const btn =
  "h-10 px-4 rounded-md border border-[color:var(--color-border)] font-heading text-xs tracking-widest hover:bg-[color:var(--color-bg)] disabled:opacity-50";

export function NotificationsCard() {
  const [state, setState] = useState<State>("loading");
  const [devices, setDevices] = useState<PushDevice[]>([]);
  const [unblock, setUnblock] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);

  const refresh = useCallback(async () => {
    const installed = runningInstalled();
    const device = detectDevice(navigator.userAgent, navigator.maxTouchPoints);
    setUnblock(unblockHow(device, installed));
    if (needsHomeScreen(device, installed)) return setState("home-screen");
    if (!pushSupported()) return setState("unsupported");
    if (!(await pushPublicKey())) return setState("not-configured");
    if (Notification.permission === "denied") return setState("blocked");
    const sub = await currentSubscription();
    const server = await subscriptionState(sub?.endpoint ?? null);
    setDevices(server.devices);
    setState(server.on ? "on" : "off");
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run(action: () => Promise<{ ok: boolean; error?: string; blocked?: boolean }>, success: string) {
    setBusy(true);
    setNote(null);
    try {
      const res = await action();
      if (res.ok) setNote({ text: success, error: false });
      else if (res.blocked) setState("blocked");
      else setNote({ text: res.error ?? "That didn't work. Try again.", error: true });
    } catch {
      setNote({ text: "That didn't work on this device. Reload the page and try again.", error: true });
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  if (state === "loading" || state === "not-configured") return null;

  return (
    <section className={card}>
      <p className="text-[10px] font-heading tracking-widest text-[color:var(--color-text-muted)]">NOTIFICATIONS</p>

      {state === "home-screen" ? (
        <p className="text-sm">
          On an iPhone or iPad, notifications only work in the app on your Home Screen. Install it with the steps above, open it from the Home Screen, and turn notifications on there.
        </p>
      ) : null}

      {state === "unsupported" ? (
        <p className="text-sm">
          This browser can&apos;t show notifications from Dad Edge OS. Chrome, Edge, Firefox, or Safari on a Mac can.
        </p>
      ) : null}

      {state === "blocked" ? (
        <p className="text-sm">Notifications are blocked on this device. {unblock}</p>
      ) : null}

      {state === "off" ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm">Get a notification on this device when something needs you.</p>
          <button
            type="button"
            disabled={busy}
            className={`${btn} shrink-0`}
            onClick={async () => {
              const key = await pushPublicKey();
              if (key) await run(() => turnOn(key), "Turned on.");
            }}
          >
            TURN ON
          </button>
        </div>
      ) : null}

      {state === "on" ? (
        <>
          <p className="text-sm">Notifications are on for this device.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} className={btn} onClick={() => run(sendTest, "Test sent. It should arrive in a few seconds.")}>
              SEND A TEST
            </button>
            <button type="button" disabled={busy} className={btn} onClick={() => run(turnOff, "Turned off.")}>
              TURN OFF
            </button>
          </div>
        </>
      ) : null}

      {devices.length > 0 && state !== "home-screen" ? (
        <div>
          <p className="text-[10px] font-heading tracking-widest text-[color:var(--color-text-muted)]">ON FOR</p>
          <ul className="text-sm mt-1 space-y-0.5">
            {devices.map((d) => (
              <li key={d.since + d.label}>{d.label}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {note ? (
        <p className={`text-xs ${note.error ? "text-[color:var(--color-danger)]" : "text-[color:var(--color-text-muted)]"}`}>{note.text}</p>
      ) : null}
    </section>
  );
}
