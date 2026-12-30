// Fetches a chat's messages and unlocks them. The text only exists in this browser.

import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { openMessage, type Me } from "../crypto/messages";
import { chatKeysQuery, findMember, type ChatKeys } from "./chat-keys";
import { api } from "./client";
import {
  conversationsQuery,
  freshConversation,
  type Conversation,
} from "./conversations";
import type { components } from "./types";

type LockedMessage = components["schemas"]["MessageOut"];

export type ChatMessage = {
  id: string;
  /** Chosen by the sender before sending, so it is known before `id`. */
  clientId: string;
  senderId: string | null;
  sentAt: Date;
  /** Null if it couldn't be unlocked, or wasn't really written by the sender. */
  text: string | null;
  deleted: boolean;
};

/**
 * The chat and its keys, good enough to unlock these messages. One locked with a newer key
 * than I know of means that someone joined, so the people may be out of date too.
 */
async function chatFor(
  messages: LockedMessage[],
  conversation: Conversation,
  me: Me,
  client: QueryClient,
) {
  const isBehind = messages.some(({ key_number }) => key_number > conversation.key_number);
  const chat = isBehind ? await freshConversation(conversation.id) : conversation;
  return { chat, keys: await client.ensureQueryData(chatKeysQuery(chat, me)) };
}

async function fetchPage(
  conversation: Conversation,
  me: Me,
  client: QueryClient,
  { before, limit, signal }: { before?: string; limit?: number; signal?: AbortSignal } = {},
) {
  const { data, response } = await api.GET("/conversations/{conversation_id}/messages", {
    params: { path: { conversation_id: conversation.id }, query: { before, limit } },
    signal,
  });
  if (!data) throw new Error(`Fetching messages failed with ${response.status}`);
  const { chat, keys } = await chatFor(data.messages, conversation, me, client);
  const messages = await Promise.all(
    data.messages.map((message) => unlock(message, chat, keys, me)),
  );
  return {
    messages: messages.reverse(),
    olderFrom: data.next_before,
    completeTo: data.messages[0]?.id ?? "",
  };
}

async function unlock(
  message: LockedMessage,
  conversation: Conversation,
  keys: ChatKeys,
  me: Me,
): Promise<ChatMessage> {
  const key = keys.opened.get(message.key_number);
  const sender = findMember(conversation, message.sender_id, me);
  const info = { conversationId: conversation.id, keyNumber: message.key_number };
  const { nonce, ciphertext, signature } = message;
  const locked =
    nonce !== null && ciphertext !== null && signature !== null
      ? { client_id: message.client_id, nonce, ciphertext, signature }
      : null;
  const text =
    locked && key && sender
      ? await openMessage(locked, key, info, sender).catch(() => null)
      : null;
  return {
    id: message.id,
    clientId: message.client_id,
    senderId: message.sender_id,
    sentAt: new Date(message.created_at),
    text,
    deleted: message.deleted_at !== null,
  };
}

/**
 * Messages this browser was told are deleted. An answer that was already on its way, or a
 * message still being unlocked, may have the text from just before.
 */
const deletedIds = new Set<string>();

/** Both lists as one, oldest first, each message once. The ids sort by time. */
function merge(one: ChatMessage[], two: ChatMessage[]): ChatMessage[] {
  const byId = new Map(
    [...one, ...two].map((message) => [
      message.id,
      deletedIds.has(message.id) ? { ...message, text: null, deleted: true } : message,
    ]),
  );
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** What this browser has of a chat. */
type Loaded = {
  /** Oldest first. */
  messages: ChatMessage[];
  /** Where the next older page starts. Null once the first message is here. */
  olderFrom: string | null;
  /**
   * The newest message that was fetched, so nothing before it is missing. Live messages
   * come after it, and some between them may have been missed.
   */
  completeTo: string;
};

const messagesKey = (conversationId: string) => ["messages", conversationId];

/** The latest messages of a chat, and any older ones already loaded. */
export const messagesQuery = (conversation: Conversation, me: Me) =>
  queryOptions({
    queryKey: messagesKey(conversation.id),
    queryFn: async ({ client, signal }): Promise<Loaded> => {
      const page = await fetchPage(conversation, me, client, { signal });
      const known = client.getQueryData<Loaded>(messagesKey(conversation.id));
      if (!known) return { ...page, messages: merge(page.messages, []) };
      const first = page.messages[0]?.id ?? "";
      const last = page.messages.at(-1)?.id ?? "";
      // Anything newer arrived live while this was being fetched.
      const newer = known.messages.filter(({ id }) => id > last);
      const older = known.messages.filter(({ id }) => id < first);
      const oldest = older[0]?.id ?? "";
      // If the page doesn't reach back that far, some in between were missed. Start
      // from this page then, and load the older ones again when they are needed.
      const connects = first <= known.completeTo;
      if (!connects || older.length === 0) {
        return { ...page, messages: merge(page.messages, newer) };
      }
      // Fetch the older ones again too. Some may have been deleted while I was offline.
      let { messages, olderFrom } = page;
      while (olderFrom && olderFrom > oldest) {
        const next = { before: olderFrom, limit: 100, signal };
        const more = await fetchPage(conversation, me, client, next);
        messages = merge(more.messages, messages);
        olderFrom = more.olderFrom;
      }
      return {
        messages: merge(messages, newer),
        olderFrom,
        completeTo: page.completeTo,
      };
    },
  });

/** Fetches again, even if the first fetch is still running and may miss what is new. */
export async function refresh(client: QueryClient, queryKey: string[]) {
  const isEmpty = ({ state }: { state: { data: unknown } }) => state.data === undefined;
  await client.cancelQueries({ queryKey, predicate: isEmpty });
  await client.invalidateQueries({ queryKey });
}

/** Adds one new message, which came in live or was just sent, to what is on screen. */
export async function receiveMessage(client: QueryClient, message: LockedMessage, me: Me) {
  void refresh(client, conversationsQuery.queryKey);
  const conversation = client
    .getQueryData(conversationsQuery.queryKey)
    ?.find(({ id }) => id === message.conversation_id);
  const queryKey = messagesKey(message.conversation_id);
  // A chat that hasn't been opened fetches everything when it is.
  if (!conversation || !client.getQueryState(queryKey)) return;
  // Still loading, or it failed. This message alone would look like the whole chat.
  if (!client.getQueryData(queryKey)) return void refresh(client, queryKey);
  try {
    const { chat, keys } = await chatFor([message], conversation, me, client);
    const opened = await unlock(message, chat, keys, me);
    client.setQueryData<Loaded>(
      queryKey,
      (known) => known && { ...known, messages: merge(known.messages, [opened]) },
    );
  } catch {
    // The chat key couldn't be fetched just now. Get the whole chat again instead.
    void client.invalidateQueries({ queryKey });
  }
}

/** A message was deleted. Takes its text off this screen at once. */
export function receiveDeleted(client: QueryClient, message: LockedMessage) {
  deletedIds.add(message.id);
  client.setQueryData<Loaded>(
    messagesKey(message.conversation_id),
    (known) => known && { ...known, messages: merge(known.messages, []) },
  );
  client.setQueryData(conversationsQuery.queryKey, (chats) =>
    chats?.map((chat) =>
      chat.last_message?.id === message.id ? { ...chat, last_message: message } : chat,
    ),
  );
  void refresh(client, conversationsQuery.queryKey);
}

/** Adds the next older page of a chat. */
export async function loadOlder(client: QueryClient, conversation: Conversation, me: Me) {
  const queryKey = messagesKey(conversation.id);
  const before = client.getQueryData<Loaded>(queryKey)?.olderFrom;
  if (!before) return;
  const page = await fetchPage(conversation, me, client, { before });
  client.setQueryData<Loaded>(queryKey, (known) =>
    // Unless the chat was loaded afresh in the meantime.
    known?.olderFrom === before
      ? {
          ...known,
          messages: merge(page.messages, known.messages),
          olderFrom: page.olderFrom,
        }
      : known,
  );
}

/** Everything that may have been missed while the live connection was down. */
export function catchUp(client: QueryClient) {
  void refresh(client, conversationsQuery.queryKey);
  void refresh(client, ["messages"]);
}

/** The newest message of a chat, for the chat list. */
export const lastMessageQuery = (conversation: Conversation, me: Me) => {
  const message = conversation.last_message;
  return queryOptions({
    queryKey: ["last-message", conversation.id, message?.id, message?.deleted_at],
    enabled: message !== null,
    // A saved message never changes, except by being deleted.
    staleTime: Infinity,
    queryFn: async ({ client }) => {
      const keys = await client.ensureQueryData(chatKeysQuery(conversation, me));
      return unlock(message!, conversation, keys, me);
    },
  });
};
