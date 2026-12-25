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
import { Avatar } from "./avatar";
import { LastActive, LastMessage } from "./conversation-preview";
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
    return <p className="px-2 text-label text-muted">No chats yet.</p>;
  }
  return (
    <ul className="flex flex-col gap-1.5">
      {data.map((conversation) => {
        const title = titleOf(conversation, me.id);
        const isOpen = conversation.id === openId;
        return (
          <li key={conversation.id}>
            {/* The space on the left is for the unread dot. */}
            <Link
              href={`/chats/${conversation.id}`}
              aria-current={isOpen ? "page" : undefined}
              className={`flex items-center gap-3 rounded-input py-3 pr-3 pl-5.5 -outline-offset-2 transition duration-150 motion-safe:active:scale-[0.985] md:pl-8.5 ${
                isOpen ? "bg-surface-2" : "hover:bg-surface-2/60"
              }`}
            >
              <Avatar
                id={avatarIdOf(conversation, me.id)}
                name={title}
                turnOn={lastFromOthers(conversation, me.id)}
              />
              <span className="min-w-0">
                <span className="block truncate font-medium">{title}</span>
                <span className="block truncate text-label text-muted">
                  {/* A new key makes each new message fade in. */}
                  <span
                    key={conversation.last_message?.id}
                    className="motion-safe:animate-appear"
                  >
                    <LastMessage conversation={conversation} />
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
