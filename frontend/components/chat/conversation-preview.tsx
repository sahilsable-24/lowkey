"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Conversation } from "@/lib/api/conversations";
import { joinsIn } from "@/lib/api/joins";
import { lastMessageQuery } from "@/lib/api/messages";
import { useMe } from "./me";
import { TypingText, useWhoIsTyping } from "./typing";

const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;

/** "now", "5m", "2h", "1d", then the date. */
function age(date: Date, now: number): string {
  const passed = now - date.getTime();
  if (passed < minute) return "now";
  if (passed < hour) return `${Math.floor(passed / minute)}m`;
  if (passed < day) return `${Math.floor(passed / hour)}h`;
  if (passed < 7 * day) return `${Math.floor(passed / day)}d`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** How long ago the chat was last active. Keeps counting while the page is open. */
export function LastActive({ sentAt }: { sentAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), minute / 2);
    return () => clearInterval(timer);
  }, []);
  return (
    <time dateTime={sentAt} className="ml-auto shrink-0 text-label text-muted">
      {age(new Date(sentAt), now)}
    </time>
  );
}

/** The last message of a chat, or that someone is typing the next one. */
export function Preview({ conversation }: { conversation: Conversation }) {
  const typing = useWhoIsTyping(conversation);
  if (typing.length === 0) return <LastMessage conversation={conversation} />;
  const names = typing.map((one) => one.display_name).join(", ");
  return <TypingText names={conversation.type === "dm" ? undefined : names} />;
}

/** The last message of a chat, unlocked here in the browser. */
function LastMessage({ conversation }: { conversation: Conversation }) {
  const me = useMe();
  const { data, isError } = useQuery({
    ...lastMessageQuery(conversation, me),
    // Show the old one until the new one is unlocked, instead of flashing empty.
    placeholderData: keepPreviousData,
  });

  if (!conversation.last_message) {
    // Of all that joined, the last is the news.
    const latest = joinsIn(conversation, me.id).at(-1);
    return latest ? `${latest.name} joined` : "No messages yet";
  }
  if (isError) return "Couldn't open the last message";
  // Not unlocked yet. The space keeps the row from changing height.
  if (!data) return "\u00a0";
  if (data.deleted) return "Message deleted";
  if (data.text === null) return "This message can't be unlocked";
  if (data.senderId === me.id) return `You: ${data.text}`;
  if (conversation.type === "dm") return data.text;
  const sender = conversation.members.find((one) => one.id === data.senderId);
  return `${sender?.display_name ?? "Deleted account"}: ${data.text}`;
}
