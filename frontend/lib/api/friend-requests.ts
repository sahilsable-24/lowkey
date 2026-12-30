// Friend requests: the two lists, and answering them.

import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { blockedQuery } from "./blocks";
import { api } from "./client";
import { conversationsQuery } from "./conversations";
import { invitesKey } from "./invites";
import { refresh } from "./messages";
import type { components } from "./types";

export type FriendRequest = components["schemas"]["FriendRequestOut"];

/** Requests waiting for my answer, and those I sent. Newest first. */
export const friendRequestsQuery = queryOptions({
  queryKey: ["friend-requests"],
  queryFn: async ({ signal }) => {
    const { data, response } = await api.GET("/friend-requests", { signal });
    if (!data) throw new Error(`Fetching requests failed with ${response.status}`);
    return data;
  },
});

/** Call when requests or blocks may have changed. Chats come and go with them. */
export async function refreshFriends(client: QueryClient) {
  await Promise.all([
    refresh(client, friendRequestsQuery.queryKey),
    refresh(client, conversationsQuery.queryKey),
    refresh(client, blockedQuery.queryKey),
    // Someone may have joined with a link.
    refresh(client, invitesKey),
  ]);
}

/** The server said no. The message says why, in words for the person who asked. */
export class RequestRefused extends Error {}

/** Asks someone to chat. Asking the same person again changes nothing. */
export async function sendRequest(username: string): Promise<FriendRequest> {
  const { data, error, response } = await api.POST("/friend-requests", {
    body: { username },
  });
  if (data) return data;
  if (response.status === 422) {
    throw new RequestRefused("Usernames have 3 to 32 letters, numbers or underscores.");
  }
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  // 401 means logged out, and the live connection takes care of that.
  if (response.status < 500 && response.status !== 401 && typeof detail === "string") {
    throw new RequestRefused(detail);
  }
  throw new Error(`Sending a request failed with ${response.status}`);
}

/** The other person was faster: it was cancelled, or answered on another device. */
export class RequestGone extends Error {}

function check(response: Response) {
  if (response.status === 404) throw new RequestGone();
  if (!response.ok) throw new Error(`Answering failed with ${response.status}`);
}

const pathOf = ({ id }: FriendRequest) => ({ params: { path: { request_id: id } } });

/** Gives the id of the new chat. */
export async function acceptRequest(request: FriendRequest): Promise<string> {
  const { data, response } = await api.POST(
    "/friend-requests/{request_id}/accept",
    pathOf(request),
  );
  check(response);
  return data!.conversation_id;
}

export async function declineRequest(request: FriendRequest) {
  const { response } = await api.POST(
    "/friend-requests/{request_id}/decline",
    pathOf(request),
  );
  check(response);
}

export async function cancelRequest(request: FriendRequest) {
  const { response } = await api.DELETE(
    "/friend-requests/{request_id}",
    pathOf(request),
  );
  check(response);
}
