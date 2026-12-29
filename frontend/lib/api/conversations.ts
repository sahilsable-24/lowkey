import { queryOptions } from "@tanstack/react-query";
import { api } from "./client";
import type { components } from "./types";

export type Conversation = components["schemas"]["ConversationOut"];

/** My chats, most recently active first. */
export const conversationsQuery = queryOptions({
  queryKey: ["conversations"],
  queryFn: async ({ signal }) => {
    const { data, response } = await api.GET("/conversations", { signal });
    if (!data) throw new Error(`Fetching chats failed with ${response.status}`);
    return data;
  },
});

/** Whose colour the chat's avatar has: the other person, or the group itself. */
export function avatarIdOf(conversation: Conversation, myId: string): string {
  const other = conversation.members.find((member) => member.id !== myId);
  return conversation.type === "dm" && other ? other.id : conversation.id;
}

/** Someone was added to a chat between two people. Only a dishonest server does that. */
export function hasIntruder({ type, members }: Conversation): boolean {
  return type === "dm" && members.length > 2;
}

/** The other person in a chat between two people, if it really is only the two of us. */
export function friendIn(conversation: Conversation, myId: string) {
  if (conversation.type !== "dm" || hasIntruder(conversation)) return undefined;
  return conversation.members.find(({ id }) => id !== myId);
}

/** The newest message, if someone else wrote it. */
export function lastFromOthers(conversation: Conversation, myId: string) {
  const message = conversation.last_message;
  return message && message.sender_id !== myId ? message.id : undefined;
}

/** A group's own name, or the other people in the chat. */
export function titleOf(conversation: Conversation, myId: string): string {
  const others = conversation.members.filter((member) => member.id !== myId);
  return (
    conversation.name ??
    (others.map((member) => member.display_name).join(", ") || "Deleted account")
  );
}
