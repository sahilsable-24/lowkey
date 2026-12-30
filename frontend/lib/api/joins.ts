import type { Conversation } from "./conversations";

/** Someone who joined a group after it was made. */
export type Join = { id: string; name: string; at: Date };

/** Everyone who joined since I'm in the group, me included, in the order they did. */
export function joinsIn(conversation: Conversation, myId: string): Join[] {
  if (conversation.type !== "group") return [];
  const made = new Date(conversation.created_at);
  const mine = conversation.members.find(({ id }) => id === myId);
  const since = mine ? new Date(mine.joined_at) : made;
  return conversation.members
    .map(({ id, display_name, joined_at }) => ({
      id,
      name: id === myId ? "You" : display_name,
      at: new Date(joined_at),
    }))
    .filter(({ at }) => at > made && at >= since)
    .sort((one, other) => one.at.getTime() - other.at.getTime());
}
