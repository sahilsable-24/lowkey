import type { QueryClient } from "@tanstack/react-query";
import { api } from "./client";
import { receiveDeleted } from "./messages";

/** Wipes my own message for everyone. Throws if the server didn't confirm it. */
export async function deleteMessage(
  client: QueryClient,
  conversationId: string,
  messageId: string,
) {
  const { data, response } = await api.DELETE(
    "/conversations/{conversation_id}/messages/{message_id}",
    { params: { path: { conversation_id: conversationId, message_id: messageId } } },
  );
  if (!data) throw new Error(`Deleting failed with ${response.status}`);
  receiveDeleted(client, data);
}
