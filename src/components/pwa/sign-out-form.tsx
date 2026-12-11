"use client";

import { useRef } from "react";
import { forgetThisDevice } from "@/lib/push/client";

/**
 * The sign-out form, with one step first: turn notifications off for this
 * device (at most two seconds), so a shared computer never shows one
 * member's notifications to the next person. Every sign-out button in the
 * app uses this; a source guard checks there's no bare /logout form left.
 */
export function SignOutForm({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={ref}
      action="/logout"
      method="post"
      className={className}
      onSubmit={(e) => {
        // form.submit() below doesn't fire this handler again, so every
        // press forgets the device first, including after Back restores
        // the page from the cache.
        e.preventDefault();
        void forgetThisDevice().finally(() => ref.current?.submit());
      }}
    >
      {children}
    </form>
  );
}
