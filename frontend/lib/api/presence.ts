// Who has the app open right now. The list of chats brings the current state, and the live
// connection the changes.

import type { QueryClient } from "@tanstack/react-query";
import { conversationsQuery, type Conversation } from "./conversations";
import type { LiveConnection, Presence } from "./live";
import { refresh } from "./messages";

// Reconnecting usually takes a moment. After this long, what I know may be wrong.
const forgetAfter = 5000;

/** Returns a function that stops listening. */
export function followPresence(client: QueryClient, socket: LiveConnection): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  function set(online: boolean, userId?: string) {
    client.setQueryData(conversationsQuery.queryKey, (chats) =>
      chats?.map((chat) => ({
        ...chat,
        members: chat.members.map((member) =>
          userId === undefined || member.id === userId ? { ...member, online } : member,
        ),
      })),
    );
  }
  const receive = ({ user_id, online }: Presence) => {
    set(online, user_id);
    // The list may be on its way right now, from just before this. Then ask again.
    if (client.isFetching({ queryKey: conversationsQuery.queryKey })) {
      void refresh(client, conversationsQuery.queryKey);
    }
  };
  const lost = () => {
    clearTimeout(timer);
    timer = setTimeout(() => set(false), forgetAfter);
  };
  // The list is fetched again on every connect.
  const back = () => clearTimeout(timer);

  socket.on("presence", receive);
  socket.on("disconnect", lost);
  socket.on("connect", back);
  return () => {
    clearTimeout(timer);
    socket.off("presence", receive);
    socket.off("disconnect", lost);
    socket.off("connect", back);
  };
}

/** Whether anyone else in this chat is here. */
export function isSomeoneHere(conversation: Conversation, myId: string): boolean {
  return conversation.members.some(({ id, online }) => online && id !== myId);
}
