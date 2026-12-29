// Blocking and unblocking people, and the list of those I blocked.

import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "./client";
import { dropUnsent } from "./send-message";
import type { components } from "./types";

export type BlockedPerson = components["schemas"]["BlockedPerson"];

/** Everyone I blocked, most recent first. */
export const blockedQuery = queryOptions({
  queryKey: ["blocks"],
  queryFn: async ({ signal }) => {
    const { data, response } = await api.GET("/blocks", { signal });
    if (!data) throw new Error(`Fetching blocks failed with ${response.status}`);
    return data;
  },
});

/** Throws if the server didn't confirm it. Fetch the chats again afterwards. */
export async function blockPerson(
  client: QueryClient,
  userId: string,
  conversationId?: string,
) {
  const { response } = await api.PUT("/blocks/{user_id}", {
    params: { path: { user_id: userId } },
  });
  if (!response.ok) throw new Error(`Blocking failed with ${response.status}`);
  if (conversationId) dropUnsent(client, conversationId);
}

/** Fine if they were already unblocked on another device. */
export async function unblockPerson({ user_id }: BlockedPerson) {
  const { response } = await api.DELETE("/blocks/{user_id}", {
    params: { path: { user_id } },
  });
  if (!response.ok) throw new Error(`Unblocking failed with ${response.status}`);
}
