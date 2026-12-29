"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { tryAgain } from "@/lib/api/client";
import {
  avatarIdOf,
  conversationsQuery,
  lastFromOthers,
  titleOf,
} from "@/lib/api/conversations";
import { isSomeoneHere } from "@/lib/api/presence";
import { isUnread } from "@/lib/api/reading";
import { Avatar } from "./avatar";
import { LastActive, Preview } from "./conversation-preview";
import { useMe } from "./me";

export function ConversationList() {
  const me = useMe();
  const openId = useParams<{ id?: string }>().id;
  const { data, isError } = useQuery(conversationsQuery);

  if (!data) {
    return isError ? (
      <p role="alert" className="px-2 text-label text-danger">
        {tryAgain}
      </p>
    ) : null;
  }
  if (data.length === 0) {
    return <p className="px-2 text-label text-muted max-md:px-0">No chats yet.</p>;
  }
  return (
    <ul className="flex flex-col gap-1.5">
      {data.map((conversation) => {
        const title = titleOf(conversation, me.id);
        const isOpen = conversation.id === openId;
        const unread = isUnread(conversation, me.id);
        const here = isSomeoneHere(conversation, me.id);
        // A chat I'm looking at is read within a moment. Wait for that, so its dot
        // doesn't flash with every message.
        const delay = unread && isOpen ? "delay-700" : "";
        return (
          <li key={conversation.id}>
            <Link
              href={`/chats/${conversation.id}`}
              aria-current={isOpen ? "page" : undefined}
              className={`relative flex items-center gap-3 rounded-input py-3 pr-3 pl-5.5 -outline-offset-2 transition duration-150 motion-safe:active:scale-[0.985] md:pl-8.5 ${
                isOpen ? "bg-surface-2" : "hover:bg-surface-2/60"
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute left-0 size-2.5 rounded-full bg-accent transition duration-200 motion-reduce:transition-none md:left-3 ${delay} ${
                  unread ? "scale-100 opacity-100" : "scale-0 opacity-0"
                }`}
              />
              <span className="relative shrink-0">
                <Avatar
                  id={avatarIdOf(conversation, me.id)}
                  name={title}
                  turnOn={lastFromOthers(conversation, me.id)}
                />
                <span
                  aria-hidden="true"
                  data-here={here || undefined}
                  className={`absolute -right-0.5 -bottom-0.5 size-3 rounded-full bg-foreground transition duration-300 motion-reduce:transition-none ${
                    here ? "scale-100 opacity-100" : "scale-0 opacity-0"
                  }`}
                />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">
                  {title}
                  {here && <span className="sr-only">, here</span>}
                  {unread && <span className="sr-only">, unread</span>}
                </span>
                <span
                  className={`block truncate text-label transition-colors duration-200 ${delay} ${
                    unread ? "text-foreground" : "text-muted"
                  }`}
                >
                  {/* A new key makes each new message fade in. */}
                  <span
                    key={conversation.last_message?.id}
                    className="motion-safe:animate-appear"
                  >
                    <Preview conversation={conversation} />
                  </span>
                </span>
              </span>
              {conversation.last_message && (
                <LastActive sentAt={conversation.last_message.created_at} />
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
