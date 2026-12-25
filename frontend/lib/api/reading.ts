// How far everyone has read. Each person has a bookmark in each chat, and it only moves
// forward. The ids of messages sort by time, so comparing ids compares places in the chat.

import type { QueryClient } from "@tanstack/react-query";
import { api } from "./client";
import { conversationsQuery, lastFromOthers, type Conversation } from "./conversations";
import type { MessageRead } from "./live";

/** Tells the server, which tells everyone in the chat. */
export async function reportRead(conversationId: string, messageId: string) {
  const { response } = await api.PUT("/conversations/{conversation_id}/read", {
    params: { path: { conversation_id: conversationId } },
    body: { message_id: messageId },
  });
  if (!response.ok) throw new Error(`Reporting reading failed with ${response.status}`);
}

/** Someone, or I on another device, has read further. */
export function receiveRead(client: QueryClient, read: MessageRead) {
  client.setQueryData(conversationsQuery.queryKey, (chats) =>
    chats?.map((chat) =>
      chat.id !== read.conversation_id
        ? chat
        : {
            ...chat,
            members: chat.members.map((member) =>
              member.id === read.user_id &&
              (member.last_read_message_id ?? "") < read.message_id
                ? { ...member, last_read_message_id: read.message_id }
                : member,
            ),
          },
    ),
  );
  // The list may be on its way right now, from just before this. Then ask again.
  if (client.isFetching({ queryKey: conversationsQuery.queryKey })) {
    void client.invalidateQueries({ queryKey: conversationsQuery.queryKey });
  }
}

/** Whether the newest message is from someone else and I haven't read it. */
export function isUnread(conversation: Conversation, myId: string): boolean {
  const newest = lastFromOthers(conversation, myId);
  const me = conversation.members.find(({ id }) => id === myId);
  return newest !== undefined && (me?.last_read_message_id ?? "") < newest;
}

/** The newest message that everyone else has read, or "" if there is none. */
export function readByAll(conversation: Conversation, myId: string): string {
  const others = conversation.members.filter(({ id }) => id !== myId);
  const places = others.map((member) => member.last_read_message_id ?? "");
  return places.sort()[0] ?? "";
}
