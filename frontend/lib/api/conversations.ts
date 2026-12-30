import { queryOptions } from "@tanstack/react-query";
import { deviceOwner, loadDeviceKeys } from "../crypto/device-keys";
import { isSameChat, rememberedKeys } from "../crypto/friend-keys";
import { findStrangers } from "../crypto/known-people";
import { api } from "./client";
import type { components } from "./types";

type FromServer = components["schemas"]["ConversationOut"];
/** The keys are the remembered ones, which can differ from what the server says now. */
type Member = FromServer["members"][number] & { keys_changed: boolean };
/** Who left while I was in the group. Only for naming and checking what they wrote. */
type FormerMember = FromServer["former_members"][number];
export type Conversation = Omit<FromServer, "members"> & {
  members: Member[];
  /** It used to be with someone else, or a chat between two people became a group. */
  replaced: boolean;
  /** The ids of members of a group who nobody seems to have invited. */
  strangers: string[];
};

/** Everything that locks, unlocks or checks gets its keys from here. */
export async function withRememberedKeys(
  chats: FromServer[],
  myId: string,
): Promise<Conversation[]> {
  const mine = await loadDeviceKeys(myId);
  const me = { id: myId, sign_public: mine?.sign_public ?? "" };
  async function remembered(member: FromServer["members"][number]): Promise<Member> {
    // Mine come from this device. See `findMember`.
    if (member.id === myId) return { ...member, keys_changed: false };
    const { changed, ...keys } = await rememberedKeys(myId, member);
    return { ...member, ...keys, keys_changed: changed };
  }
  async function rememberedFormer(one: FormerMember): Promise<FormerMember> {
    const { receive_public, sign_public } = await rememberedKeys(myId, one);
    return { ...one, receive_public, sign_public };
  }
  async function wasReplaced({ id, type, members }: FromServer): Promise<boolean> {
    if (type !== "dm") return !(await isSameChat(myId, id));
    const others = members.filter((member) => member.id !== myId);
    // Nobody left if they deleted their account. More than one is an intruder anyway.
    return others.length === 1 && !(await isSameChat(myId, id, others[0].id));
  }
  return Promise.all(
    chats.map(async (chat) => {
      const replaced = await wasReplaced(chat);
      const members = await Promise.all(chat.members.map(remembered));
      const former_members = await Promise.all(
        chat.former_members.map(rememberedFormer),
      );
      const strangers =
        chat.type === "group" && !replaced
          ? await findStrangers(me, { ...chat, members, former_members })
          : [];
      return { ...chat, members, former_members, replaced, strangers };
    }),
  );
}

async function fetchConversations(signal?: AbortSignal): Promise<Conversation[]> {
  const { data, response } = await api.GET("/conversations", { signal });
  if (!data) throw new Error(`Fetching chats failed with ${response.status}`);
  const myId = await deviceOwner();
  if (!myId) throw new Error("Logged out on this browser");
  return withRememberedKeys(data, myId);
}

/** One chat as it is right now, for when the list on screen may be behind. */
export async function freshConversation(id: string): Promise<Conversation> {
  const found = (await fetchConversations()).find((chat) => chat.id === id);
  if (!found) throw new Error("This chat is gone");
  return found;
}

/** My chats, most recently active first. */
export const conversationsQuery = queryOptions({
  queryKey: ["conversations"],
  queryFn: ({ signal }) => fetchConversations(signal),
});

/** Whether the people or keys are not the ones this browser remembers. */
export function isTampered(conversation: Conversation, myId: string): boolean {
  const { members, strangers } = conversation;
  return (
    hasIntruder(conversation, myId) ||
    strangers.length > 0 ||
    members.some((one) => one.keys_changed)
  );
}

/** Whose colour the chat's avatar has: the other person, or the group itself. */
export function avatarIdOf(conversation: Conversation, myId: string): string {
  const other = conversation.members.find((member) => member.id !== myId);
  return conversation.type === "dm" && other ? other.id : conversation.id;
}

/**
 * Whether a chat between two people is anything but me and at most one other. Leaving me
 * out counts too, or a stranger could take my place. Only a dishonest server does that.
 */
export function hasIntruder(conversation: Conversation, myId: string): boolean {
  const { type, members, former_members, replaced } = conversation;
  // Nobody can leave a chat between two people.
  if (replaced || (type === "dm" && former_members.length > 0)) return true;
  const others = members.filter(({ id }) => id !== myId);
  return type === "dm" && (others.length > 1 || others.length === members.length);
}

/** The other person in a chat between two people, if it really is only the two of us. */
export function friendIn(conversation: Conversation, myId: string) {
  if (conversation.type !== "dm" || hasIntruder(conversation, myId)) return undefined;
  return conversation.members.find(({ id }) => id !== myId);
}

/** The newest message, if someone else wrote it. */
export function lastFromOthers(conversation: Conversation, myId: string) {
  const message = conversation.last_message;
  return message && message.sender_id !== myId ? message.id : undefined;
}

/** Also of someone who left a group. */
export function nameIn(conversation: Conversation, userId: string | null): string {
  const everyone = [...conversation.members, ...conversation.former_members];
  return everyone.find(({ id }) => id === userId)?.display_name ?? "Deleted account";
}

/** A group's own name, or the other people in the chat. */
export function titleOf(conversation: Conversation, myId: string): string {
  const others = conversation.members.filter((member) => member.id !== myId);
  return (
    conversation.name ??
    (others.map((member) => member.display_name).join(", ") || "Deleted account")
  );
}
