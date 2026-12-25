"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { Conversation } from "@/lib/api/conversations";
import type { ChatMessage } from "@/lib/api/messages";
import { reportRead } from "@/lib/api/reading";
import { useMe } from "./me";

/**
 * Moves my bookmark to the newest message from someone else, once it is really in front
 * of me: this window is the one in use, and the chat is scrolled to the end.
 */
export function useReportReading(
  conversation: Conversation,
  messages: ChatMessage[] | undefined,
  scroller: RefObject<HTMLElement | null>,
) {
  const me = useMe();
  const newest = messages?.findLast(({ senderId }) => senderId !== me.id)?.id;
  const bookmark =
    conversation.members.find(({ id }) => id === me.id)?.last_read_message_id ?? "";
  const reported = useRef("");

  useEffect(() => {
    const element = scroller.current;
    if (!element || !newest || newest <= bookmark) return;

    function look() {
      if (reported.current === newest || !document.hasFocus()) return;
      if (document.visibilityState !== "visible") return;
      // The list is reversed, so the end is at 0 and earlier is negative.
      if (Math.abs(element!.scrollTop) > 80) return;
      reported.current = newest!;
      reportRead(conversation.id, newest!).catch(() => {
        // Not important enough to bother anyone. The next look tries again.
        reported.current = "";
      });
    }

    look();
    element.addEventListener("scroll", look, { passive: true });
    window.addEventListener("focus", look);
    window.addEventListener("online", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      element.removeEventListener("scroll", look);
      window.removeEventListener("focus", look);
      window.removeEventListener("online", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [conversation.id, newest, bookmark, scroller]);
}
