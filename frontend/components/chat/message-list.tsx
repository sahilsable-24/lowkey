import { Fragment, useMemo, useRef } from "react";
import type { ChatMessage } from "@/lib/api/messages";
import type { Draft, OutgoingMessage } from "@/lib/api/send-message";
import { useArrivals } from "./motion";

const hour = 60 * 60 * 1000;

/** "Today 7:42 PM", "Yesterday 7:42 PM" or "Mon, Dec 21, 7:42 PM", in the reader's style. */
function describeTime(date: Date): string {
  const time = date.toLocaleTimeString(undefined, { timeStyle: "short" });
  const daysAgo = (days: number) => {
    const day = new Date();
    day.setDate(day.getDate() - days);
    return day.toDateString() === date.toDateString();
  };
  if (daysAgo(0)) return `Today ${time}`;
  if (daysAgo(1)) return `Yesterday ${time}`;
  const thisYear = date.getFullYear() === new Date().getFullYear();
  const day = date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: thisYear ? undefined : "numeric",
  });
  return `${day}, ${time}`;
}

/** The same before and after sending, so a bubble stays the same bubble. */
const keyOf = (one: { senderId: string | null; clientId: string }) =>
  `${one.senderId}:${one.clientId}`;

function OutgoingStatus({
  message,
  onSendAgain,
  onDiscard,
}: {
  message: OutgoingMessage;
  onSendAgain: (draft: Draft) => void;
  onDiscard: (draft: Draft) => void;
}) {
  if (message.state === "sending") return null;
  if (message.state === "offline") {
    return (
      <p className="self-end text-caption text-muted">
        Waiting for a connection
      </p>
    );
  }
  return (
    <p role="alert" className="self-end text-caption text-danger">
      Not sent.{" "}
      <button
        type="button"
        onClick={() => onSendAgain(message)}
        className="-my-3 cursor-pointer py-3 underline underline-offset-2"
      >
        Try again
      </button>{" "}
      <button
        type="button"
        onClick={() => onDiscard(message)}
        className="-my-3 ml-2 cursor-pointer py-3 underline underline-offset-2"
      >
        Delete
      </button>
    </p>
  );
}

export function MessageList({
  messages,
  outbox,
  onSendAgain,
  onDiscard,
  myId,
  nameOf,
}: {
  messages: ChatMessage[];
  outbox: OutgoingMessage[];
  onSendAgain: (draft: Draft) => void;
  onDiscard: (draft: Draft) => void;
  myId: string;
  nameOf: (userId: string | null) => string;
}) {
  // The live line can bring my own message back before the sending request finishes.
  const arrived = new Set(messages.map(({ clientId }) => clientId));
  const waiting = outbox.filter(({ clientId }) => !arrived.has(clientId));
  const everything = [
    ...messages.map((message) => ({ ...message, outgoing: undefined })),
    ...waiting.map((outgoing) => ({
      ...outgoing,
      senderId: myId,
      sentAt: outgoing.writtenAt,
      outgoing,
    })),
  ];

  const list = useRef<HTMLOListElement>(null);
  const allKeys = everything.map(keyOf).join(" ");
  useArrivals(
    list,
    useMemo(() => (allKeys ? allKeys.split(" ") : []), [allKeys]),
  );

  /** After a quiet hour. */
  const showsTime = (index: number) =>
    index === 0 ||
    everything[index].sentAt.getTime() - everything[index - 1].sentAt.getTime() > hour;
  /** Messages in a row from one person sit closer together. */
  const followsOwn = (index: number) =>
    !showsTime(index) && everything[index - 1].senderId === everything[index].senderId;

  return (
    <ol ref={list} className="relative flex flex-col px-4 py-6 empty:hidden md:px-10">
      {everything.map((message, index) => {
        const { senderId, sentAt, text, outgoing } = message;
        const mine = senderId === myId;
        return (
          <Fragment key={keyOf(message)}>
            {showsTime(index) && (
              <li className="pt-5 pb-1 text-center text-caption text-muted">
                <time dateTime={sentAt.toISOString()}>{describeTime(sentAt)}</time>
              </li>
            )}
            <li
              data-key={keyOf(message)}
              data-mine={mine || undefined}
              className={`max-w-[80%] rounded-bubble px-4 py-2.5 wrap-anywhere whitespace-pre-wrap transition-opacity duration-200 md:max-w-[65%] ${
                followsOwn(index) ? "mt-1" : "mt-3"
              } ${outgoing ? "opacity-60" : ""} ${
                mine ? "self-end bg-foreground text-background" : "self-start bg-surface-3"
              }`}
            >
              <span className="sr-only">{mine ? "You" : nameOf(senderId)}: </span>
              {text ?? (
                <span className="italic opacity-70">
                  This message can&apos;t be unlocked
                </span>
              )}
            </li>
            {outgoing && (
              <li className="flex flex-col pt-1.5 empty:hidden">
                <OutgoingStatus
                  message={outgoing}
                  onSendAgain={onSendAgain}
                  onDiscard={onDiscard}
                />
              </li>
            )}
          </Fragment>
        );
      })}
    </ol>
  );
}
