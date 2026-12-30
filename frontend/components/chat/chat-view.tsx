"use client";

import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { tryAgain } from "@/lib/api/client";
import {
  conversationsQuery,
  friendIn,
  isTampered,
  nameIn,
  titleOf,
  type Conversation,
} from "@/lib/api/conversations";
import { groupEvents } from "@/lib/api/group-events";
import { messagesQuery } from "@/lib/api/messages";
import { isSomeoneHere } from "@/lib/api/presence";
import { readByAll } from "@/lib/api/reading";
import { useOutbox, useSendMessage } from "@/lib/api/send-message";
import { BlockButton } from "../friends/block-person";
import { GroupName } from "../groups/group-people";
import { InviteButton } from "../groups/invite-keys";
import { BackLink } from "./back-link";
import { ChatAvatar } from "./chat-avatar";
import { Composer } from "./composer";
import { useMe } from "./me";
import { MessageList } from "./message-list";
import { DeleteDialog } from "./delete-message";
import { NewChat } from "./new-chat";
import { OlderMessages } from "./older-messages";
import { useReportReading } from "./reading";
import { FriendName } from "./safety-code";
import { TamperedNotice } from "./tampered";
import { TypingBubble } from "./typing";

function Notice({ children, alert }: { children: ReactNode; alert?: boolean }) {
  return (
    <p
      role={alert ? "alert" : undefined}
      className={`m-auto px-6 text-center text-label ${alert ? "text-danger" : "text-muted"}`}
    >
      {children}
    </p>
  );
}

function Header({ conversation }: { conversation?: Conversation }) {
  const me = useMe();
  const title = conversation && titleOf(conversation, me.id);
  const friend = conversation && friendIn(conversation, me.id);
  // Not while the server may be cheating: its people could be the wrong ones.
  const canInvite =
    conversation?.type === "group" &&
    conversation.members.find(({ id }) => id === me.id)?.role === "admin" &&
    !isTampered(conversation, me.id);
  const here = conversation !== undefined && isSomeoneHere(conversation, me.id);
  return (
    <header className="flex h-20 shrink-0 items-center gap-3 border-b border-divider px-4 md:px-10">
      <BackLink />
      {conversation && title && (
        <>
          <div className="relative flex min-w-0 items-center gap-3">
            <ChatAvatar conversation={conversation} size="small" />
            <div className="min-w-0">
              {friend ? (
                <FriendName key={friend.id} friend={friend} />
              ) : conversation.type === "group" ? (
                <GroupName key={conversation.id} group={conversation} />
              ) : (
                <h2 className="truncate text-heading">{title}</h2>
              )}
              {/* Opens and closes, so the name glides aside instead of jumping. */}
              <div
                aria-hidden={!here}
                className={`grid text-label text-muted transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
                  here ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"
                }`}
              >
                <p className="min-h-0 overflow-hidden">here</p>
              </div>
            </div>
          </div>
          {canInvite && <InviteButton key={conversation.id} group={conversation} />}
          {friend && (
            <BlockButton
              key={friend.id}
              userId={friend.id}
              name={friend.display_name}
              conversationId={conversation.id}
              className="-mr-4 ml-auto"
            />
          )}
        </>
      )}
    </header>
  );
}

function Messages({ conversation }: { conversation: Conversation }) {
  const me = useMe();
  const { data, isError } = useQuery(messagesQuery(conversation, me));

  const outbox = useOutbox(conversation.id);
  const { send, sendAgain, discard } = useSendMessage(conversation, me);
  const [deletingId, setDeletingId] = useState<string>();
  const [waving, setWaving] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  useReportReading(conversation, data?.messages, scroller);

  const tampered = isTampered(conversation, me.id);
  // Its messages may not open at all, so don't wait for them.
  if (!data && tampered) return <TamperedNotice conversation={conversation} />;
  if (!data) return isError ? <Notice alert>{tryAgain}</Notice> : null;
  const nameOf = (id: string | null) => nameIn(conversation, id);
  const events = groupEvents(conversation, me.id);
  const isEmpty = data.messages.length + outbox.length + events.length === 0;
  const canSend = conversation.can_send && !tampered;
  const isBetweenTwo = conversation.type === "dm" && conversation.members.length === 2;
  return (
    <>
      {/* Reversed, so the browser starts at the bottom and stays there. */}
      <div
        ref={scroller}
        role="log"
        aria-label="Messages"
        className="relative flex min-h-0 flex-1 touch-pan-y touch-pinch-zoom flex-col-reverse overflow-x-hidden overflow-y-auto motion-safe:animate-settle"
      >
        <TypingBubble conversation={conversation} />
        {isEmpty && !(isBetweenTwo && canSend) && <Notice>No messages yet</Notice>}
        {/* Always here, so that even the first message is animated. */}
        <MessageList
          messages={data.messages}
          events={events}
          hasOlder={data.olderFrom !== null}
          outbox={outbox}
          onSendAgain={sendAgain}
          onDiscard={discard}
          onDelete={setDeletingId}
          myId={me.id}
          readUpTo={readByAll(conversation, me.id)}
          nameOf={nameOf}
          isGroup={conversation.type === "group"}
        />
        {/* After the list, so that it sits above the wave that was just sent. */}
        {isBetweenTwo && canSend && (isEmpty || waving) && (
          <NewChat
            conversation={conversation}
            onWave={() => {
              setWaving(true);
              send("👋");
            }}
            onGone={() => setWaving(false)}
          />
        )}
        {data.olderFrom && (
          <OlderMessages conversation={conversation} olderFrom={data.olderFrom} />
        )}
      </div>
      {deletingId && (
        <DeleteDialog
          conversationId={conversation.id}
          messageId={deletingId}
          onClose={() => setDeletingId(undefined)}
        />
      )}
      {canSend ? (
        <Composer
          conversationId={conversation.id}
          placeholder={`Message ${titleOf(conversation, me.id)}`}
          onSend={(text) => {
            send(text);
            // Back to the newest message, which is position 0 in a reversed list. At
            // once, because the new message would interrupt a smooth scroll.
            scroller.current?.scrollTo({ top: 0 });
          }}
        />
      ) : tampered ? (
        <TamperedNotice conversation={conversation} />
      ) : (
        // As high as the message box, so the messages above stay in place.
        <p className="flex min-h-18.5 shrink-0 items-center justify-center px-6 pt-2 pb-4 text-center text-label text-muted md:min-h-21.5 md:pb-7">
          You can&apos;t send messages here right now.
        </p>
      )}
    </>
  );
}

export function ChatView({ conversationId }: { conversationId: string }) {
  const { data, isError, isFetching } = useQuery(conversationsQuery);
  const conversation = data?.find((one) => one.id === conversationId);

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <Header conversation={conversation} />
      {conversation && <Messages key={conversation.id} conversation={conversation} />}
      {/* A chat that was just added may still be on its way. */}
      {data && !conversation && !isFetching && (
        <Notice>This chat isn&apos;t available.</Notice>
      )}
      {!data && isError && <Notice alert>{tryAgain}</Notice>}
    </div>
  );
}
