// Gets the keys of a chat, and makes a new one if the chat is new or someone joined.

import { queryOptions } from "@tanstack/react-query";
import {
  lockChatSecret,
  newChatSecret,
  openChatKey,
  type Me,
} from "../crypto/messages";
import { isStillMe } from "../crypto/device-keys";
import { api } from "./client";
import {
  freshConversation,
  hasIntruder,
  isTampered,
  type Conversation,
} from "./conversations";

export type ChatKeys = {
  /** Opened keys by number. A key that can't be opened is left out. */
  opened: Map<number, CryptoKey>;
  /**
   * The newest one for writing. Only from someone who is in the chat now, or the server
   * could invent a former member and hand out a key it knows. 0 if there is none.
   */
  writeWith: number;
};

/**
 * The public keys of a member, or of someone who left, to check what they wrote. My own
 * come from this device and not from the server, so it
 * can't pass off another key as mine.
 */
export function findMember(conversation: Conversation, id: string | null, me: Me) {
  const isThem = (one: { id: string }) => one.id === id;
  const member =
    conversation.members.find(isThem) ?? conversation.former_members.find(isThem);
  if (member?.id !== me.id) return member;
  const { receive_public, sign_public } = me.keys;
  return { ...member, receive_public, sign_public };
}

async function fetchCopies(conversationId: string) {
  const { data, response } = await api.GET("/conversations/{conversation_id}/keys", {
    params: { path: { conversation_id: conversationId } },
  });
  if (!data) throw new Error(`Fetching chat keys failed with ${response.status}`);
  return data;
}

async function makeNewKey(conversation: Conversation, me: Me) {
  // Someone else may have logged in from another tab. Nobody could open this key.
  if (!(await isStillMe(me.id))) throw new Error("The account has changed");
  const info = { conversationId: conversation.id, keyNumber: conversation.key_number + 1 };
  const secret = newChatSecret();
  const copies = await Promise.all(
    conversation.members.map(({ id }) =>
      lockChatSecret(secret, info, findMember(conversation, id, me)!, me),
    ),
  );
  const { response } = await api.POST("/conversations/{conversation_id}/keys", {
    params: { path: { conversation_id: conversation.id } },
    body: { key_number: info.keyNumber, copies },
  });
  // 409: someone else made one at the same moment, or yet another person joined.
  if (!response.ok && response.status !== 409) {
    throw new Error(`Saving a chat key failed with ${response.status}`);
  }
}

/**
 * The chat once its newest key is good for everyone in it. Whoever first needs a new key
 * makes it, which can be the person who just joined. So nobody has to wait for others.
 */
async function withUsableKey(id: string, me: Me): Promise<Conversation> {
  for (let tries = 0; tries < 4; tries += 1) {
    // Always asks the server, because the key must cover everyone who is in it now.
    const conversation = await freshConversation(id);
    // With strangers I can still read what I have keys for, but they get no new one.
    if (!conversation.needs_new_key || conversation.strangers.length > 0) {
      return conversation;
    }
    if (hasIntruder(conversation, me.id)) break;
    await makeNewKey(conversation, me);
  }
  throw new Error("This chat has no key that everyone can use");
}

/** Every key of the chat that I can open. */
async function openKeys(conversation: Conversation, me: Me): Promise<ChatKeys> {
  const opened = new Map<number, CryptoKey>();
  let writeWith = 0;
  for (const copy of await fetchCopies(conversation.id)) {
    const author = findMember(conversation, copy.created_by, me);
    if (!author) continue;
    const info = { conversationId: conversation.id, keyNumber: copy.key_number };
    try {
      opened.set(copy.key_number, await openChatKey(copy, info, author, me));
      const isIn = conversation.members.some(({ id }) => id === author.id);
      if (isIn) writeWith = Math.max(writeWith, copy.key_number);
    } catch {
      // Damaged or faked. The messages it belongs to will say they can't be unlocked.
    }
  }
  return { opened, writeWith };
}

/** Every version of a chat's keys. */
export const chatKeysKey = (conversationId: string) => ["chat-keys", conversationId];

export const chatKeysQuery = (conversation: Conversation, me: Me) =>
  queryOptions({
    // Asks again when there is a newer key, or when one has to be made.
    queryKey: [
      ...chatKeysKey(conversation.id),
      conversation.key_number,
      conversation.needs_new_key,
      conversation.strangers.length > 0,
    ],
    // A key never changes once it is made.
    staleTime: Infinity,
    queryFn: async (): Promise<ChatKeys> => {
      // They would get a copy of the key, and the safety code wouldn't show it.
      if (hasIntruder(conversation, me.id)) throw new Error("Wrong people in this chat");
      const current = conversation.needs_new_key
        ? await withUsableKey(conversation.id, me)
        : conversation;
      const keys = await openKeys(current, me);
      const isUsable = keys.writeWith >= current.key_number;
      if (isUsable || isTampered(current, me.id)) return keys;
      // The newest one is damaged, and nobody can write with an older one. Make another.
      try {
        await makeNewKey(current, me);
        return await openKeys(await withUsableKey(conversation.id, me), me);
      } catch {
        // Then I can at least read what I have keys for.
        return keys;
      }
    },
  });
