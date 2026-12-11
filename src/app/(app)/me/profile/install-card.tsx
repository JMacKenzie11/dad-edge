"use client";

import { useEffect, useState } from "react";
import { detectDevice, installHow, type InstallHow } from "@/lib/pwa/device";
import {
  canPromptInstall,
  promptInstall,
  runningInstalled,
  watchInstallPrompt,
} from "@/lib/pwa/install-prompt";

/**
 * How to install the app on the device in front of him, or an Install
 * button where the browser offers one. Hidden inside the installed app and
 * on devices we can't give steps for. Steps per device: src/lib/pwa/device.ts.
 */
export function InstallCard() {
  const [how, setHow] = useState<InstallHow | null>(null);
  const [canPrompt, setCanPrompt] = useState(false);

  useEffect(() => {
    if (runningInstalled()) return;
    setHow(installHow(detectDevice(navigator.userAgent, navigator.maxTouchPoints)));
    setCanPrompt(canPromptInstall());
    return watchInstallPrompt(() => {
      setCanPrompt(canPromptInstall());
      if (runningInstalled()) setHow(null);
    });
  }, []);

  if (!how) return null;
  const button = how.button && canPrompt;

  return (
    <section className="p-4 rounded-[var(--radius-card)] bg-[color:var(--color-surface)] border border-[color:var(--color-border)] flex items-center justify-between gap-3">
      <div>
        <p className="text-[10px] font-heading tracking-widest text-[color:var(--color-text-muted)]">INSTALL THE APP</p>
        <p className="text-sm mt-1">
          {button
            ? "Put Dad Edge OS on your home screen or dock so it opens in its own window."
            : `Put Dad Edge OS on your home screen or dock so it opens in its own window. ${how.steps}`}
        </p>
      </div>
      {button ? (
        <button
          type="button"
          onClick={() => {
            void promptInstall().then((accepted) => {
              if (accepted) setHow(null);
            });
          }}
          className="h-10 px-4 rounded-md border border-[color:var(--color-border)] font-heading text-xs tracking-widest shrink-0 hover:bg-[color:var(--color-bg)]"
        >
          INSTALL
        </button>
      ) : null}
    </section>
  );
}
