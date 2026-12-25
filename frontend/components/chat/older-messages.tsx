"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { Conversation } from "@/lib/api/conversations";
import { loadOlder } from "@/lib/api/messages";
import { useMe } from "./me";

/** Sits above the messages, and loads the next older ones shortly before it is reached. */
export function OlderMessages({
  conversation,
  olderFrom,
}: {
  conversation: Conversation;
  olderFrom: string;
}) {
  const me = useMe();
  const client = useQueryClient();
  const marker = useRef<HTMLDivElement>(null);
  const { mutate, isError, isPending } = useMutation({
    mutationFn: () => loadOlder(client, conversation, me),
    retry: 2,
  });

  // Starts over after every page, because the marker may still be in sight.
  useEffect(() => {
    const element = marker.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        mutate();
      },
      { root: element.parentElement, rootMargin: "600px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [olderFrom, mutate]);

  return (
    <div
      ref={marker}
      className="flex min-h-11 shrink-0 items-center justify-center text-caption text-muted"
    >
      {isPending && "Loading older messages"}
      {isError && (
        <button
          type="button"
          onClick={() => mutate()}
          className="h-11 cursor-pointer px-4 underline underline-offset-2"
        >
          Couldn&apos;t load older messages. Try again
        </button>
      )}
    </div>
  );
}
