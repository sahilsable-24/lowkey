// Starting a group.

import { api } from "./client";

/** Including me. The server checks it too. */
export const mostMembers = 20;

/** The server said no. The message says why, in words for the person who asked. */
export class GroupRefused extends Error {}

/** Gives the id of the new chat. */
export async function createGroup(name: string, friendIds: string[]): Promise<string> {
  const { data, error, response } = await api.POST("/groups", {
    body: { name, member_ids: friendIds },
  });
  if (data) return data.conversation_id;
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  // 401 means logged out, and the live connection takes care of that.
  if (response.status < 500 && response.status !== 401 && typeof detail === "string") {
    throw new GroupRefused(detail);
  }
  throw new Error(`Creating a group failed with ${response.status}`);
}
