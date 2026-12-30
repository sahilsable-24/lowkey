// Sends messages. One stays in the outbox, visible in the chat, until the server has it.

import {
  mutationOptions,
  onlineManager,
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { isStillMe } from "../crypto/device-keys";
import { lockMessage, type Me } from "../crypto/messages";
import { chatKeysKey, chatKeysQuery } from "./chat-keys";
import { api } from "./client";
import { conversationsQuery, isTampered, type Conversation } from "./conversations";
import { receiveMessage } from "./messages";

/** What was written. The same `clientId` on every attempt means it is saved only once. */
export type Draft = { clientId: string; text: string; writtenAt: Date };

export type OutgoingMessage = Draft & { state: "sending" | "offline" | "failed" };

/** The server answered and said no, so asking again at once is pointless. */
class Refused extends Error {}

/** Someone just joined, or another browser made a newer key. Lock it again with that. */
class OldKey extends Error {}

const outboxKey = (conversationId: string) => ["send-message", conversationId];

const isUnsent = ({ status }: { status: string }) =>
  status === "pending" || status === "error";

/** Whether any chat has messages the server doesn't have yet. */
export function hasUnsent(client: QueryClient): boolean {
  return client.getMutationCache().getAll().some(({ state }) => isUnsent(state));
}

/** Forgets what is still unsent in a chat. */
export function dropUnsent(client: QueryClient, conversationId: string) {
  const outbox = client.getMutationCache();
  outbox
    .findAll({ mutationKey: outboxKey(conversationId) })
    .filter(({ state }) => isUnsent(state))
    .forEach((unsent) => outbox.remove(unsent));
}

const sendMutation = (conversation: Conversation, me: Me) =>
  mutationOptions({
    mutationKey: outboxKey(conversation.id),
    // One at a time, so messages arrive in the order they were written.
    scope: { id: conversation.id },
    // A failed message must stay until it is sent again.
    gcTime: Infinity,
    retry: (failures, error) => failures < 2 && !(error instanceof Refused),
    retryDelay: (failures, error) =>
      error instanceof OldKey ? 0 : Math.min(1000 * 2 ** failures, 30_000),
    mutationFn: async ({ clientId, text }: Draft, { client }) => {
      // People may have joined since this was written.
      const chat =
        client
          .getQueryData(conversationsQuery.queryKey)
          ?.find(({ id }) => id === conversation.id) ?? conversation;
      // It would be saved under the name of whoever logged in from another tab.
      if (!(await isStillMe(me.id))) throw new Refused("The account has changed");
      if (isTampered(chat, me.id)) throw new Refused("Keys have changed");
      const keys = await client.ensureQueryData(chatKeysQuery(chat, me));
      const keyNumber = keys.writeWith;
      const key = keys.opened.get(keyNumber);
      if (!key) throw new Refused("No key for this chat can be opened");
      const info = { conversationId: conversation.id, keyNumber };
      const { data, response } = await api.POST(
        "/conversations/{conversation_id}/messages",
        {
          params: { path: { conversation_id: conversation.id } },
          body: await lockMessage(text, key, info, me, clientId),
        },
      );
      if (data) return data;
      if (response.status === 409) {
        // Also in case a damaged key couldn't be replaced the last time.
        client.removeQueries({ queryKey: chatKeysKey(conversation.id) });
        await client.invalidateQueries({ queryKey: conversationsQuery.queryKey });
        throw new OldKey("Someone joined, so there is a new key");
      }
      const message = `Sending failed with ${response.status}`;
      throw response.status < 500 ? new Refused(message) : new Error(message);
    },
    // Runs before it leaves the outbox, so the message never blinks out of the chat.
    onSuccess: (saved, _draft, _result, { client }) =>
      receiveMessage(client, saved, me),
  });

export function useSendMessage(conversation: Conversation, me: Me) {
  const client = useQueryClient();
  const { mutate } = useMutation(sendMutation(conversation, me));
  /** Takes a message that failed out of the outbox. False if it isn't there any more. */
  function discard({ clientId }: Draft): boolean {
    const outbox = client.getMutationCache();
    const failed = outbox.find({
      mutationKey: outboxKey(conversation.id),
      status: "error",
      predicate: ({ state }) => (state.variables as Draft).clientId === clientId,
    });
    if (failed) outbox.remove(failed);
    return failed !== undefined;
  }

  return {
    send: (text: string) =>
      mutate({ clientId: crypto.randomUUID(), text, writtenAt: new Date() }),
    /** Swaps the failed attempt for a new one. */
    sendAgain: ({ clientId, text, writtenAt }: Draft) => {
      if (discard({ clientId, text, writtenAt })) mutate({ clientId, text, writtenAt });
    },
    discard,
  };
}

/** Messages the server doesn't have yet, oldest first. */
export function useOutbox(conversationId: string): OutgoingMessage[] {
  // A message also pauses while it waits for the one before it, which isn't being offline.
  const online = useSyncExternalStore(
    (changed) => onlineManager.subscribe(changed),
    () => onlineManager.isOnline(),
    () => true,
  );
  const unsent = useMutationState({
    filters: {
      mutationKey: outboxKey(conversationId),
      predicate: ({ state }) => isUnsent(state),
    },
    select: ({ state }) => ({
      ...(state.variables as Draft),
      failed: state.status === "error",
    }),
  });
  return unsent.map(({ failed, ...draft }) => ({
    ...draft,
    state: failed ? "failed" : online ? "sending" : "offline",
  }));
}
