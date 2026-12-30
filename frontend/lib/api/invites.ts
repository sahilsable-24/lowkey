// The links that let people join a group. Only its admin can see and make them.

import { queryOptions } from "@tanstack/react-query";
import { loadDeviceKeys } from "../crypto/device-keys";
import { acceptInvitation, newInvitation } from "../crypto/invitations";
import type { Me } from "../crypto/messages";
import { api } from "./client";
import { GroupRefused } from "./groups";
import type { components } from "./types";

type Schemas = components["schemas"];
export type Invite = Schemas["InviteOut"];
export type NewInvite = Pick<Schemas["NewInvite"], "lasts" | "max_uses">;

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

/**
 * The secret part of the link is only given this once: what the server recognises it by,
 * and the key to the signed invitation, which the server never sees.
 */
export async function createInvite(groupId: string, invite: NewInvite, me: Me) {
  const { secret, ...sealed } = await newInvitation(groupId, me);
  const { data, error, response } = await api.POST("/groups/{group_id}/invites", {
    params: { path: { group_id: groupId } },
    body: { ...invite, ...sealed },
  });
  if (data) return { id: data.id, secret: `${data.token}.${secret}` };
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
export function inviteLink(origin: string, secret: string): string {
  return `${origin}/join#${secret}`;
}

/** "45 minutes", "24 hours" or "7 days". */
export function timeLeft(expiresAt: string, now: number): string {
  const minutes = (new Date(expiresAt).getTime() - now) / 60_000;
  const say = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;
  if (minutes < 90) return say(Math.max(1, Math.round(minutes)), "minute");
  const hours = minutes / 60;
  return hours < 47 ? say(Math.round(hours), "hour") : say(Math.round(hours / 24), "day");
}

export type InvitePreview = Schemas["InvitePreview"];

/** Expired, used up, cancelled or badly copied. The server doesn't say which. */
export class InviteGone extends Error {}
export class LoggedOut extends Error {}

function refuse(response: Response, error: unknown): never {
  // 422 is a text that can't be a link at all.
  if (response.status === 404 || response.status === 422) throw new InviteGone();
  if (response.status === 401) throw new LoggedOut();
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  if (response.status < 500 && typeof detail === "string") throw new GroupRefused(detail);
  throw new Error(`Using an invite failed with ${response.status}`);
}

function partsOf(secret: string) {
  const [token, key, ...more] = secret.split(".");
  if (!token || !key || more.length > 0) throw new InviteGone();
  return { token, key };
}

/** What a link leads to. Doesn't use it up. */
export async function lookAtInvite(secret: string): Promise<InvitePreview> {
  const { token } = partsOf(secret);
  const { data, error, response } = await api.POST("/invites/look", { body: { token } });
  return data ?? refuse(response, error);
}

/** Gives the id of the group's chat. Joining twice is fine. */
export async function joinGroup(secret: string, group: InvitePreview): Promise<string> {
  const { token, key } = partsOf(secret);
  const me = await api.GET("/me");
  if (!me.data) return refuse(me.response, me.error);
  // Browsers sometimes clear stored data. Logging in brings the keys back.
  const keys = await loadDeviceKeys(me.data.id);
  if (!keys) throw new LoggedOut();
  const signed = await acceptInvitation(
    key,
    group.sign_public ?? "",
    group.group_id,
    { id: me.data.id, keys },
  ).catch(() => {
    // The end of the link wasn't copied completely.
    throw new InviteGone();
  });
  const { data, error, response } = await api.POST("/invites/join", {
    body: { token, ...signed },
  });
  return data?.conversation_id ?? refuse(response, error);
}
