"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { friendRequestsQuery } from "@/lib/api/friend-requests";

/** Above the chats, with the number of people waiting for an answer. */
export function RequestsLink() {
  const isOpen = usePathname() === "/chats/requests";
  const { data } = useQuery(friendRequestsQuery);
  const waiting = data?.received.length ?? 0;
  return (
    <Link
      href="/chats/requests"
      aria-current={isOpen ? "page" : undefined}
      className={`mb-1.5 flex h-13 items-center justify-between rounded-input pr-3 font-medium -outline-offset-2 transition duration-150 motion-safe:active:scale-[0.985] md:pl-3 ${
        isOpen ? "bg-surface-2 max-md:pl-3" : "hover:bg-surface-2/60"
      }`}
    >
      Requests
      {waiting > 0 && (
        <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-accent px-2 text-caption font-medium motion-safe:animate-appear">
          {waiting}
          <span className="sr-only"> waiting</span>
        </span>
      )}
    </Link>
  );
}
