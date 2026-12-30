// The links that let people join a group. Only its admin can see and make them.

import { queryOptions } from "@tanstack/react-query";
import { api } from "./client";
import { GroupRefused } from "./groups";
import type { components } from "./types";

type Schemas = components["schemas"];
export type Invite = Schemas["InviteOut"];
export type NewInvite = Schemas["NewInvite"];

/** Those of every group, for fetching them again. */
export const invitesKey = ["invites"];

/** The links of a group that still work, newest first. Without their secret part. */
export const invitesQuery = (groupId: string) =>
  queryOptions({
    queryKey: [...invitesKey, groupId],
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET("/groups/{group_id}/invites", {
        params: { path: { group_id: groupId } },
        signal,
      });
      if (!data) throw new Error(`Fetching invites failed with ${response.status}`);
      return data;
    },
  });

/** The secret part is only given this once. */
export async function createInvite(groupId: string, invite: NewInvite) {
  const { data, error, response } = await api.POST("/groups/{group_id}/invites", {
    params: { path: { group_id: groupId } },
    body: invite,
  });
  if (data) return data;
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  // 401 means logged out, and the live connection takes care of that.
  if (response.status < 500 && response.status !== 401 && typeof detail === "string") {
    throw new GroupRefused(detail);
  }
  throw new Error(`Making an invite failed with ${response.status}`);
}

/** Fine if it had already stopped working. */
export async function cancelInvite(groupId: string, inviteId: string) {
  const { response } = await api.DELETE("/groups/{group_id}/invites/{invite_id}", {
    params: { path: { group_id: groupId, invite_id: inviteId } },
  });
  if (!response.ok) throw new Error(`Cancelling failed with ${response.status}`);
}

/**
 * The secret comes after a "#", which browsers keep to themselves. So it never ends up in
 * the logs of a server on the way.
 */
export function inviteLink(origin: string, token: string): string {
  return `${origin}/join#${token}`;
}

/** "45 minutes", "24 hours" or "7 days". */
export function timeLeft(expiresAt: string, now: number): string {
  const minutes = (new Date(expiresAt).getTime() - now) / 60_000;
  const say = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;
  if (minutes < 90) return say(Math.max(1, Math.round(minutes)), "minute");
  const hours = minutes / 60;
  return hours < 47 ? say(Math.round(hours), "hour") : say(Math.round(hours / 24), "day");
}
