// Gets the keys of a chat, and makes the first one if the chat is new.

import { queryOptions } from "@tanstack/react-query";
import {
  lockChatSecret,
  newChatSecret,
  openChatKey,
  type Me,
} from "../crypto/messages";
import { isStillMe } from "../crypto/device-keys";
import { api } from "./client";
import { hasIntruder, type Conversation } from "./conversations";

/** Opened chat keys by number. A key that can't be opened is left out. */
export type ChatKeys = Map<number, CryptoKey>;

/**
 * A member's public keys. My own come from this device and not from the server, so it
 * can't pass off another key as mine.
 */
export function findMember(conversation: Conversation, id: string | null, me: Me) {
  const member = conversation.members.find((one) => one.id === id);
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

async function makeFirstKey(conversation: Conversation, me: Me) {
  // Someone else may have logged in from another tab. Nobody could open this key.
  if (!(await isStillMe(me.id))) throw new Error("The account has changed");
  const info = { conversationId: conversation.id, keyNumber: 1 };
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
  // 409: someone else opened the new chat at the same moment, so theirs is used.
  if (!response.ok && response.status !== 409) {
    throw new Error(`Saving a chat key failed with ${response.status}`);
  }
}

export const chatKeysQuery = (conversation: Conversation, me: Me) =>
  queryOptions({
    queryKey: ["chat-keys", conversation.id],
    // A key never changes once it is made.
    staleTime: Infinity,
    queryFn: async (): Promise<ChatKeys> => {
      // They would get a copy of the key, and the safety code wouldn't show it.
      if (hasIntruder(conversation, me.id)) throw new Error("Wrong people in this chat");
      let copies = await fetchCopies(conversation.id);
      if (copies.length === 0) {
        await makeFirstKey(conversation, me);
        copies = await fetchCopies(conversation.id);
      }
      if (copies.length === 0) throw new Error("This chat has no key");

      const keys: ChatKeys = new Map();
      for (const copy of copies) {
        const author = findMember(conversation, copy.created_by, me);
        if (!author) continue;
        const info = { conversationId: conversation.id, keyNumber: copy.key_number };
        try {
          keys.set(copy.key_number, await openChatKey(copy, info, author, me));
        } catch {
          // Damaged or faked. The messages it belongs to will say they can't be unlocked.
        }
      }
      return keys;
    },
  });
