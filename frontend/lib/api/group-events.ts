import type { Conversation } from "./conversations";

/** Someone who joined a group after it was made, or left it. */
export type GroupEvent = { key: string; name: string; what: "joined" | "left"; at: Date };

/** Who came and went since I'm in the group, me included, in the order it happened. */
export function groupEvents(conversation: Conversation, myId: string): GroupEvent[] {
  if (conversation.type !== "group") return [];
  const made = new Date(conversation.created_at);
  const mine = conversation.members.find(({ id }) => id === myId);
  const since = mine ? new Date(mine.joined_at) : made;
  const joined = conversation.members
    .map(({ id, display_name, joined_at }) => ({
      key: `${id} joined`,
      name: id === myId ? "You" : display_name,
      what: "joined" as const,
      at: new Date(joined_at),
    }))
    .filter(({ at }) => at > made && at >= since);
  // The server only names those who left while I was here.
  const left = conversation.former_members.map(({ id, display_name, left_at }) => ({
    key: `${id} left`,
    name: display_name,
    what: "left" as const,
    at: new Date(left_at),
  }));
  return [...joined, ...left].sort((one, two) => one.at.getTime() - two.at.getTime());
}
