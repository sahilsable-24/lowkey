"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { hasUnsent } from "@/lib/api/send-message";
import { isStillMe, onAccountChange } from "@/lib/crypto/device-keys";

/**
 * All tabs share one login. If someone else logs in from another tab, this one has to
 * start over, or it would mix their chats with the keys of the person before.
 */
export function useSameAccount(myId?: string) {
  const client = useQueryClient();
  useEffect(() => {
    if (!myId) return;
    async function check() {
      // Not being able to look is no reason to throw anyone out.
      if (await isStillMe(myId!).catch(() => true)) return;
      // These can't be sent any more, so don't ask about them on the way out.
      client.getMutationCache().clear();
      window.location.replace("/chats");
    }
    const stop = onAccountChange(check);
    // A sleeping tab doesn't hear about it, so look again when it wakes up.
    document.addEventListener("visibilitychange", check);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", check);
    };
  }, [client, myId]);
}

/** Has the browser ask before closing or refreshing while messages are still unsent. */
export function useLeaveWarning() {
  const client = useQueryClient();
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (hasUnsent(client)) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [client]);
}
