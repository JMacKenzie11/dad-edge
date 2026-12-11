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
  const leaving = useRef(false);
  return (
    <form
      ref={ref}
      action="/logout"
      method="post"
      className={className}
      onSubmit={(e) => {
        if (leaving.current) return; // the second, real submit
        e.preventDefault();
        leaving.current = true;
        void forgetThisDevice().finally(() => ref.current?.submit());
      }}
    >
      {children}
    </form>
  );
}
