"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { friendRequestsQuery, type FriendRequest } from "@/lib/api/friend-requests";
import { Avatar } from "../chat/avatar";
import { useKnock } from "../chat/motion";
import { toneOf } from "../chat/tone";

// The same spring as the "+" button above it.
const springy =
  "transition-transform duration-400 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none";
// Darker, so that two people with the same colour can still be told apart.
const behind = `absolute size-9 rounded-[10px] brightness-65 ${springy}`;
const places = [
  "-translate-x-1 -rotate-14 group-hover:-translate-x-2 group-hover:-rotate-24",
  "translate-x-1 rotate-14 group-hover:translate-x-2 group-hover:rotate-24",
];

/** Whoever asked last in front, and up to two others behind. */
function Faces({ waiting }: { waiting: FriendRequest[] }) {
  const [first, ...others] = waiting;
  const element = useRef<HTMLSpanElement>(null);
  useKnock(element, first?.id);
  return (
    <span
      ref={element}
      aria-hidden="true"
      className="relative flex size-12 shrink-0 items-center justify-center"
    >
      {first ? (
        <>
          {others.slice(0, 2).map((request, index) => (
            <span
              key={request.id}
              className={`${behind} ${places[index]} ${toneOf(request.user_id)}`}
            />
          ))}
          <span key={first.id} className="relative motion-safe:animate-appear">
            <Avatar id={first.user_id} name={first.display_name} size="small" />
          </span>
        </>
      ) : (
        // An empty place, for whoever comes next.
        <span className="size-10 rounded-[11px] border-2 border-dashed border-line" />
      )}
    </span>
  );
}

function summary(waiting: FriendRequest[]) {
  const [first, ...others] = waiting;
  if (!first) return "Nobody waiting";
  if (others.length === 0) return `${first.display_name} wants to chat`;
  // Short, because there is little room.
  if (others.length === 1) return `${first.display_name} and ${others[0].display_name}`;
  return `${first.display_name} and ${others.length} others`;
}

/** Above the chats: who is at the door. */
export function RequestsLink() {
  const isOpen = usePathname() === "/chats/requests";
  const { data } = useQuery(friendRequestsQuery);
  const waiting = data?.received ?? [];
  return (
    <Link
      href="/chats/requests"
      aria-current={isOpen ? "page" : undefined}
      // Lined up with the chats below it.
      className={`group mb-1.5 flex items-center gap-3 rounded-input py-3 pr-3 pl-5.5 -outline-offset-2 transition duration-150 motion-safe:active:scale-[0.985] md:pl-8.5 ${
        isOpen ? "bg-surface-2" : "hover:bg-surface-2/60"
      }`}
    >
      <Faces waiting={waiting} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">Requests</span>
        <span
          className={`block truncate text-label ${waiting.length > 0 ? "text-foreground" : "text-muted"}`}
        >
          {/* Empty until it is known. The space keeps the height. */}
          {data ? summary(waiting) : "\u00a0"}
        </span>
      </span>
      {waiting.length > 0 && (
        <span
          // A new key makes it pop each time the number changes.
          key={waiting.length}
          className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-accent px-2 text-caption font-medium motion-safe:animate-pop"
        >
          {waiting.length}
          <span className="sr-only"> waiting</span>
        </span>
      )}
    </Link>
  );
}
