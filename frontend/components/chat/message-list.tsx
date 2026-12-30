import { Fragment, useMemo, useRef } from "react";
import type { GroupEvent } from "@/lib/api/group-events";
import type { ChatMessage } from "@/lib/api/messages";
import type { Draft, OutgoingMessage } from "@/lib/api/send-message";
import { Avatar } from "./avatar";
import { DeleteButton, useHold } from "./delete-message";
import { useArrivals, usePullForTimes } from "./motion";
import { toneOf } from "./tone";

const hour = 60 * 60 * 1000;

const timeOf = (date: Date) => date.toLocaleTimeString(undefined, { timeStyle: "short" });

/** "Today 7:42 PM", "Yesterday 7:42 PM" or "Mon, Dec 21, 7:42 PM", in the reader's style. */
function describeTime(date: Date): string {
  const time = timeOf(date);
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

function EventLine({ event }: { event: GroupEvent }) {
  return (
    <li className="mt-3 self-center px-6 py-1 text-center text-caption wrap-anywhere text-muted motion-safe:animate-appear">
      {event.name} {event.what}
    </li>
  );
}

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
  events,
  hasOlder,
  outbox,
  onSendAgain,
  onDiscard,
  onDelete,
  myId,
  readUpTo,
  nameOf,
  isGroup,
}: {
  messages: ChatMessage[];
  /** People who came or left, in the order they did. */
  events: GroupEvent[];
  /** Whether there are older messages that aren't loaded yet. */
  hasOlder: boolean;
  outbox: OutgoingMessage[];
  onSendAgain: (draft: Draft) => void;
  onDiscard: (draft: Draft) => void;
  /** Asks before deleting my message with this id. */
  onDelete: (messageId: string) => void;
  myId: string;
  /** Everyone else has read up to this message id. */
  readUpTo: string;
  nameOf: (userId: string | null) => string;
  /** Shows who wrote what. Between two people that is clear. */
  isGroup: boolean;
}) {
  // The live line can bring my own message back before the sending request finishes.
  const arrived = new Set(messages.map(({ clientId }) => clientId));
  const waiting = outbox.filter(({ clientId }) => !arrived.has(clientId));
  const everything = [
    ...messages.map((message) => ({ ...message, outgoing: undefined })),
    ...waiting.map((outgoing) => ({
      ...outgoing,
      id: undefined,
      deleted: false,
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
  usePullForTimes(list);
  const hold = useHold();

  // "Read" sits under my newest message that was read, until someone answers it.
  const answered = messages.findLastIndex(({ senderId }) => senderId !== myId);
  const lastRead = messages
    .slice(answered + 1)
    .findLast(({ id, deleted }) => id <= readUpTo && !deleted);

  /** Who came or left between this message and the one before it. */
  function eventsBefore(index: number): GroupEvent[] {
    // At the first unsent one, or the end of the list, come all that are left.
    if (index > messages.length) return [];
    const after = messages[index - 1]?.sentAt;
    const until = messages[index]?.sentAt;
    return events.filter(({ at }) => {
      if (until && at > until) return false;
      // Those belong further up, between messages that aren't loaded yet.
      return after ? at > after : !(hasOlder && until);
    });
  }

  /** After a quiet hour. */
  const showsTime = (index: number) =>
    index === 0 ||
    everything[index].sentAt.getTime() - everything[index - 1].sentAt.getTime() > hour;
  /** Messages in a row from one person sit closer together. */
  const followsOwn = (index: number) =>
    !showsTime(index) &&
    everything[index - 1].senderId === everything[index].senderId &&
    eventsBefore(index).length === 0;

  return (
    <ol
      ref={list}
      className="group/list relative flex flex-col px-4 py-6 empty:hidden md:px-10"
    >
      {everything.map((message, index) => {
        const { id, senderId, sentAt, text, deleted, outgoing } = message;
        const mine = senderId === myId;
        // Once for all messages in a row from the same person.
        const showsWriter = isGroup && !mine && !followsOwn(index);
        const askToDelete = mine && id && !deleted ? () => onDelete(id) : undefined;
        return (
          <Fragment key={keyOf(message)}>
            {eventsBefore(index).map((event) => (
              <EventLine key={event.key} event={event} />
            ))}
            {showsTime(index) && (
              <li className="pt-5 pb-1 text-center text-caption text-muted">
                <time dateTime={sentAt.toISOString()}>{describeTime(sentAt)}</time>
              </li>
            )}
            {showsWriter && (
              // Screen readers hear the name with every message instead.
              <li
                aria-hidden="true"
                className="relative mt-4 ml-10 max-w-[80%] self-start pb-1 text-caption text-muted motion-safe:animate-appear md:max-w-[65%]"
              >
                <span className="block truncate">{nameOf(senderId)}</span>
                {/* Beside the first bubble, so it stays put when more follow. */}
                <span className="absolute top-full -left-10 mt-2">
                  <Avatar id={senderId ?? "0"} name={nameOf(senderId)} size="tiny" />
                </span>
              </li>
            )}
            <li
              data-key={keyOf(message)}
              data-mine={mine || undefined}
              {...(askToDelete && hold(askToDelete))}
              className={`group max-w-[80%] rounded-bubble pointer-fine:relative px-4 py-2.5 wrap-anywhere whitespace-pre-wrap transition-[opacity,translate,background-color] duration-200 group-data-pulling/list:transition-none md:max-w-[65%] ${
                followsOwn(index) ? "mt-1" : showsWriter ? "" : "mt-3"
              } ${outgoing ? "opacity-60" : ""} ${
                mine
                  ? "self-end pointer-coarse:translate-x-[var(--pull,0px)]"
                  : `self-start ${isGroup ? "ml-10" : ""}`
              } ${
                deleted
                  ? "text-muted inset-ring inset-ring-line"
                  : mine
                    ? toneOf(myId)
                    : "bg-surface-3"
              } ${
                // Otherwise a long press selects the text instead.
                askToDelete
                  ? "pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]"
                  : ""
              }`}
            >
              {/* With a mouse, beside the bubble on hover. On touch screens, in a column
                  just off the right edge, which is uncovered by dragging. */}
              <time
                aria-hidden="true"
                dateTime={sentAt.toISOString()}
                className={`pointer-events-none absolute text-caption whitespace-nowrap text-muted pointer-fine:top-1/2 pointer-fine:-translate-y-1/2 pointer-fine:opacity-0 pointer-fine:transition-opacity pointer-fine:duration-150 pointer-fine:group-hover:opacity-100 pointer-coarse:left-full pointer-coarse:mt-1 pointer-coarse:transition-[translate] pointer-coarse:duration-200 group-data-pulling/list:transition-none ${
                  mine
                    ? "pointer-fine:right-full pointer-coarse:ml-4 md:pointer-coarse:ml-10 " +
                      (askToDelete ? "pointer-fine:mr-10" : "pointer-fine:mr-3")
                    : "pointer-fine:left-full pointer-fine:ml-3 pointer-coarse:translate-x-[var(--pull,0px)]"
                }`}
              >
                {timeOf(sentAt)}
              </time>
              {askToDelete && <DeleteButton onClick={askToDelete} />}
              <span className="sr-only">
                {mine ? "You" : nameOf(senderId)}, {timeOf(sentAt)}:{" "}
              </span>
              {deleted
                ? "Message deleted"
                : (text ?? (
                    <span className="italic opacity-70">
                      This message can&apos;t be unlocked
                    </span>
                  ))}
            </li>
            {lastRead && !outgoing && lastRead.clientId === message.clientId && mine && (
              <li className="self-end pt-1.5 text-caption text-muted motion-safe:animate-appear">
                Read
              </li>
            )}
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
      {waiting.length === 0 &&
        eventsBefore(messages.length).map((event) => (
          <EventLine key={event.key} event={event} />
        ))}
    </ol>
  );
}
